import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

public class ChatServer {
    private static final int TCP_PORT = 5001;
    private static final int UDP_PORT = 5002;
    private static final int HTTP_PORT = 8080;

    public static class PacketRecord {
        public final String client;
        public final String protocol;
        public final long timestamp;
        public final int size;
        public final int sequence;
        public final boolean delivered;
        public final boolean reordered;
        public PacketRecord(String client, String protocol, long timestamp, int size, int sequence, boolean delivered, boolean reordered) {
            this.client = client; this.protocol = protocol; this.timestamp = timestamp;
            this.size = size; this.sequence = sequence; this.delivered = delivered; this.reordered = reordered;
        }
        String status() { return !delivered ? "LOST" : (reordered ? "REORDERED" : "DELIVERED"); }
        String toJson() {
            return "{\"client\":\"" + esc(client) + "\",\"protocol\":\"" + protocol + "\",\"timestamp\":" + timestamp
                + ",\"size\":" + size + ",\"sequence\":" + sequence + ",\"delivered\":" + delivered
                + ",\"reordered\":" + reordered + ",\"status\":\"" + status() + "\"}";
        }
    }

    public static class ChatMessage {
        public final int id; public final String username; public final String text;
        public final String protocol; public final long timestamp; public final int sequence; public final int size;
        ChatMessage(int id, String u, String t, String p, long ts, int seq, int size) {
            this.id=id; this.username=u; this.text=t; this.protocol=p; this.timestamp=ts; this.sequence=seq; this.size=size;
        }
        String toJson() {
            return "{\"id\":" + id + ",\"username\":\"" + esc(username) + "\",\"text\":\"" + esc(text)
                + "\",\"protocol\":\"" + protocol + "\",\"timestamp\":" + timestamp + ",\"sequence\":" + sequence + ",\"size\":" + size + "}";
        }
    }

    private static final Set<ClientHandler> tcpClients = ConcurrentHashMap.newKeySet();
    private static final Map<String, InetSocketAddress> udpClients = new ConcurrentHashMap<>();
    private static final List<PacketRecord> packetLog = Collections.synchronizedList(new ArrayList<>());;
    private static final List<ChatMessage> messages = Collections.synchronizedList(new ArrayList<>());;
    private static final Object seqLock = new Object();
    private static int nextSeqTcp = 1;
    private static int nextSeqUdp = 1;
    private static int nextMsgId = 1;
    private static volatile int udpLossRate = 0;
    private static volatile int reorderRate = 20;
    private static volatile String mode = "TCP";
    private static volatile DatagramSocket udpSocket;
    private static final ScheduledExecutorService scheduler = Executors.newScheduledThreadPool(4);
    private static volatile boolean stormOn = false;
    private static Thread stormThread;

    static String esc(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ");
    }

    static void addPacket(PacketRecord pr) {
        packetLog.add(pr);
        while (packetLog.size() > 1000) packetLog.remove(0);
    }

    static ChatMessage publish(String username, String text, String protocol) {
        long now = System.currentTimeMillis();
        int size = text.getBytes(StandardCharsets.UTF_8).length;
        int seq;
        synchronized (seqLock) { seq = "UDP".equals(protocol) ? nextSeqUdp++ : nextSeqTcp++; }
        boolean isUdp = "UDP".equals(protocol);
        boolean lost = isUdp && (ThreadLocalRandom.current().nextInt(100) < udpLossRate);
        boolean reordered = isUdp && !lost && (ThreadLocalRandom.current().nextInt(100) < reorderRate);
        addPacket(new PacketRecord(username, protocol, now, size, seq, !lost, reordered));
        if (lost) return null;
        ChatMessage m;
        synchronized (seqLock) { m = new ChatMessage(nextMsgId++, username, text, protocol, now, seq, size); }
        Runnable deliver = () -> {
            messages.add(m);
            broadcastToTcp("CHAT|" + protocol + "|" + username + "|" + text);
            broadcastToUdp(protocol + "|" + username + "|" + text);
        };
        if (reordered) scheduler.schedule(deliver, 120, TimeUnit.MILLISECONDS);
        else deliver.run();
        return m;
    }

    static void broadcastToTcp(String line) {
        for (ClientHandler h : new ArrayList<>(tcpClients)) h.send(line);
    }
    static void broadcastToUdp(String line) {
        if (udpSocket == null) return;
        byte[] data = line.getBytes(StandardCharsets.UTF_8);
        for (InetSocketAddress addr : udpClients.values()) {
            try { udpSocket.send(new DatagramPacket(data, data.length, addr)); } catch (IOException ignored) {}
        }
    }

    // Simple JSON field readers (no regex, avoids escape issues)
    static int optInt(String body, String[] keys, int fallback) {
        for (String k : keys) {
            int at = body.indexOf("\"" + k + "\"");
            if (at < 0) continue;
            int colon = body.indexOf(':', at);
            if (colon < 0) continue;
            int i = colon + 1;
            while (i < body.length() && (body.charAt(i) == ' ' || body.charAt(i) == '\t')) i++;
            int j = i;
            if (j < body.length() && body.charAt(j) == '-') j++;
            while (j < body.length() && Character.isDigit(body.charAt(j))) j++;
            if (j > i) {
                try { return Integer.parseInt(body.substring(i, j)); } catch (NumberFormatException ex) { /* next key */ }
            }
        }
        return fallback;
    }
    static String optStr(String body, String key, String fallback) {
        int at = body.indexOf("\"" + key + "\"");
        if (at < 0) return fallback;
        int colon = body.indexOf(':', at);
        if (colon < 0) return fallback;
        int q1 = body.indexOf('"', colon + 1);
        if (q1 < 0) return fallback;
        int q2 = body.indexOf('"', q1 + 1);
        if (q2 < 0) return fallback;
        return body.substring(q1 + 1, q2);
    }
    static int clamp(int v) { return Math.max(0, Math.min(100, v)); }

    static void sendJson(com.sun.net.httpserver.HttpExchange ex, String json) throws IOException {
        ex.getResponseHeaders().set("Content-Type", "application/json");
        ex.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        ex.getResponseHeaders().set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
        ex.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type");
        byte[] b = json.getBytes(StandardCharsets.UTF_8);
        ex.sendResponseHeaders(200, b.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(b); }
    }
    static String readBody(com.sun.net.httpserver.HttpExchange ex) throws IOException {
        return new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
    }

    static String statusJson() {
        int tcpP = 0, udpP = 0, lost = 0, reord = 0, delivered = 0, udpDelivered = 0;
        synchronized (packetLog) {
            for (PacketRecord p : packetLog) {
                if ("TCP".equals(p.protocol)) tcpP++; else udpP++;
                if (!p.delivered) lost++; else delivered++;
                if (p.reordered) reord++;
                if ("UDP".equals(p.protocol) && p.delivered) udpDelivered++;
            }
        }
        double lossObserved = udpP == 0 ? 0 : Math.round(1000.0 * lost / (double) udpP) / 10.0;
        return "{\"mode\":\"" + mode + "\",\"protocol\":\"" + mode + "\",\"udpLossRate\":" + udpLossRate
            + ",\"lossRate\":" + udpLossRate + ",\"rate\":" + udpLossRate
            + ",\"receivedLossRate\":" + udpLossRate + ",\"lossObservedPercent\":" + lossObserved
            + ",\"reorderRate\":" + reorderRate
            + ",\"tcpClients\":" + tcpClients.size() + ",\"udpClients\":" + udpClients.size()
            + ",\"tcpPackets\":" + tcpP + ",\"udpPackets\":" + udpP + ",\"packetCount\":" + packetLog.size()
            + ",\"totalPackets\":" + packetLog.size() + ",\"delivered\":" + delivered + ",\"lost\":" + lost
            + ",\"reordered\":" + reord + ",\"storm\":" + stormOn + ",\"messages\":" + messages.size() + "}";
    }

    static void setStorm(boolean on) {
        stormOn = on;
        if (on && (stormThread == null || !stormThread.isAlive())) {
            stormThread = new Thread(() -> {
                int n = 0;
                while (stormOn) {
                    publish("traffic", "traffic message " + (++n), "UDP");
                    try { Thread.sleep(180); } catch (InterruptedException e) { break; }
                }
            });
            stormThread.setDaemon(true);
            stormThread.start();
        }
    }

    static void startHttp() throws IOException {
        HttpServer http = HttpServer.create(new InetSocketAddress("0.0.0.0", HTTP_PORT), 0);
        http.createContext("/api/status", ex -> { try { sendJson(ex, statusJson()); } catch (Exception e) { e.printStackTrace(); } });
        http.createContext("/api/packets", ex -> {
            try {
                StringBuilder sb = new StringBuilder("[");
                synchronized (packetLog) {
                    for (int i = 0; i < packetLog.size(); i++) { if (i > 0) sb.append(","); sb.append(packetLog.get(i).toJson()); }
                }
                sendJson(ex, sb.append("]").toString());
            } catch (Exception e) { e.printStackTrace(); }
        });
        http.createContext("/api/messages", ex -> {
            try {
                if ("POST".equals(ex.getRequestMethod())) {
                    String body = readBody(ex);
                    String user = optStr(body, "username", "guest");
                    String text = optStr(body, "text", "");
                    String proto = optStr(body, "protocol", "TCP").toUpperCase(Locale.ROOT);
                    if (!"UDP".equals(proto)) proto = "TCP";
                    if (user.isBlank()) user = "guest";
                    ChatMessage m = publish(user, text, proto);
                    sendJson(ex, m == null
                        ? "{\"delivered\":false,\"status\":\"LOST\",\"protocol\":\"" + proto + "\"}"
                        : "{\"delivered\":true,\"status\":\"DELIVERED\",\"message\":" + m.toJson() + "}");
                } else {
                    int after = 0;
                    String q = ex.getRequestURI().getRawQuery();
                    if (q != null) {
                        int at = q.indexOf("after=");
                        if (at >= 0) {
                            int end = at + 6;
                            while (end < q.length() && Character.isDigit(q.charAt(end))) end++;
                            if (end > at + 6) after = Integer.parseInt(q.substring(at + 6, end));
                        }
                    }
                    StringBuilder sb = new StringBuilder("{\"messages\":[");
                    boolean first = true;
                    synchronized (messages) {
                        for (ChatMessage m : messages) if (m.id > after) { if (!first) sb.append(","); first = false; sb.append(m.toJson()); }
                    }
                    sb.append("]}");
                    sendJson(ex, sb.toString());
                }
            } catch (Exception e) { e.printStackTrace(); }
        });
        http.createContext("/api/settings", ex -> {
            try {
                if ("POST".equals(ex.getRequestMethod())) {
                    String body = readBody(ex);
                    udpLossRate = clamp(optInt(body, new String[]{"udpLossRate", "lossRate", "rate", "receivedLossRate"}, udpLossRate));
                    reorderRate = clamp(optInt(body, new String[]{"reorderRate"}, reorderRate));
                    String md = optStr(body, "mode", "");
                    if (md.equalsIgnoreCase("TCP") || md.equalsIgnoreCase("UDP")) mode = md.toUpperCase(Locale.ROOT);
                    if (body.contains("\"storm\":true")) setStorm(true);
                    if (body.contains("\"storm\":false")) setStorm(false);
                }
                sendJson(ex, statusJson());
            } catch (Exception e) { e.printStackTrace(); }
        });
        http.createContext("/api/burst", ex -> {
            try {
                String body = "POST".equals(ex.getRequestMethod()) ? readBody(ex) : "";
                int count = clamp(optInt(body, new String[]{"count"}, 20));
                if (count == 0) count = 20;
                String user = optStr(body, "username", "guest");
                String proto = optStr(body, "protocol", mode).toUpperCase(Locale.ROOT);
                if (!"UDP".equals(proto)) proto = "TCP";
                int delivered = 0;
                for (int i = 1; i <= count; i++) if (publish(user, "burst message " + i + " of " + count, proto) != null) delivered++;
                sendJson(ex, "{\"sent\":" + count + ",\"delivered\":" + delivered + ",\"protocol\":\"" + proto + "\"}");
            } catch (Exception e) { e.printStackTrace(); }
        });
        http.setExecutor(Executors.newCachedThreadPool());
        http.start();
        System.out.println("HTTP API on port " + HTTP_PORT);
    }

    public static void main(String[] args) throws Exception {
        startHttp();

        Thread tcpThread = new Thread(() -> {
            try (ServerSocket server = new ServerSocket(TCP_PORT)) {
                System.out.println("TCP listener on port " + TCP_PORT);
                while (true) {
                    Socket s = server.accept();
                    ClientHandler h = new ClientHandler(s);
                    tcpClients.add(h);
                    h.start();
                }
            } catch (IOException e) { e.printStackTrace(); }
        });
        tcpThread.setDaemon(true);
        tcpThread.start();

        Thread udpThread = new Thread(() -> {
            try {
                udpSocket = new DatagramSocket(UDP_PORT);
                System.out.println("UDP listener on port " + UDP_PORT);
                byte[] buf = new byte[2048];
                while (true) {
                    DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                    udpSocket.receive(pkt);
                    String raw = new String(pkt.getData(), 0, pkt.getLength(), StandardCharsets.UTF_8).trim();
                    String user = "udp-user"; String text = raw;
                    int bar = raw.indexOf('|');
                    if (bar > 0) { user = raw.substring(0, bar).trim(); text = raw.substring(bar + 1); }
                    if (user.isBlank()) user = "udp-user";
                    udpClients.put(user + "@" + pkt.getAddress().getHostAddress() + ":" + pkt.getPort(),
                        new InetSocketAddress(pkt.getAddress(), pkt.getPort()));
                    if (text.startsWith("/loss ")) {
                        udpLossRate = clamp(Integer.parseInt(text.substring(6).trim()));
                        broadcastToUdp("INFO|loss rate set to " + udpLossRate + "%");
                        broadcastToTcp("INFO|loss rate set to " + udpLossRate + "%");
                    } else if (!text.isEmpty()) {
                        publish(user, text, "UDP");
                    }
                }
            } catch (Exception e) { e.printStackTrace(); }
        });
        udpThread.setDaemon(true);
        udpThread.start();

        System.out.println("ChatServer ready");
        Thread.currentThread().join();
    }

    static class ClientHandler extends Thread {
        private final Socket socket;
        private final PrintWriter out;
        private final BufferedReader in;
        private String username = "tcp-user";
        ClientHandler(Socket socket) throws IOException {
            this.socket = socket;
            this.out = new PrintWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true);
            this.in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
        }
        void send(String line) { out.println(line); }
        public void run() {
            try {
                send("WELCOME|TCP|chat ready");
                String line;
                while ((line = in.readLine()) != null) {
                    line = line.trim();
                    if (line.isEmpty()) continue;
                    if (line.startsWith("JOIN ")) {
                        username = line.substring(5).trim();
                        if (username.isBlank()) username = "tcp-user";
                        publish(username, "joined the chat", "TCP");
                    } else if (line.startsWith("/nick ")) {
                        username = line.substring(6).trim();
                        send("INFO|name set to " + username);
                    } else if (line.startsWith("/loss ")) {
                        udpLossRate = clamp(Integer.parseInt(line.substring(6).trim()));
                        send("INFO|loss rate set to " + udpLossRate + "%");
                        broadcastToUdp("INFO|loss rate set to " + udpLossRate + "%");
                    } else if (line.equals("/bye")) {
                        break;
                    } else {
                        String user = username; String text = line;
                        int bar = line.indexOf('|');
                        if (bar > 0 && bar < 32) { user = line.substring(0, bar).trim(); text = line.substring(bar + 1); }
                        publish(user, text, "TCP");
                    }
                }
            } catch (Exception ignored) {
            } finally {
                tcpClients.remove(this);
                try { socket.close(); } catch (IOException ignored) {}
            }
        }
    }
}