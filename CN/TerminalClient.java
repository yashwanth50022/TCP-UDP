import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;

public class TerminalClient {
    private static volatile boolean running = true;

    public static void main(String[] args) throws Exception {
        String mode = args.length > 0 ? args[0].toLowerCase() : "tcp";
        String name = args.length > 1 ? args[1] : "terminal-user";
        if ("udp".equals(mode)) runUdp(name);
        else runTcp(name);
    }

    private static void runTcp(String name) throws Exception {
        Socket socket = new Socket("127.0.0.1", 5001);
        PrintWriter out = new PrintWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true);
        BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
        Thread reader = new Thread(() -> {
            try {
                String line;
                while (running && (line = in.readLine()) != null) System.out.println(line);
            } catch (IOException ignored) { }
        });
        reader.setDaemon(true);
        reader.start();
        out.println("JOIN " + name);
        Scanner kb = new Scanner(System.in, StandardCharsets.UTF_8.name());
        while (running) {
            String line = kb.nextLine();
            if (line.equals("/bye")) { out.println("/bye"); running = false; break; }
            out.println(name + "|" + line);
        }
        socket.close();
    }

    private static void runUdp(String name) throws Exception {
        DatagramSocket socket = new DatagramSocket();
        InetAddress host = InetAddress.getByName("127.0.0.1");
        Thread reader = new Thread(() -> {
            byte[] buf = new byte[2048];
            try {
                while (running) {
                    DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                    socket.receive(pkt);
                    System.out.println(new String(pkt.getData(), 0, pkt.getLength(), StandardCharsets.UTF_8));
                }
            } catch (IOException ignored) { }
        });
        reader.setDaemon(true);
        reader.start();
        Scanner kb = new Scanner(System.in, StandardCharsets.UTF_8.name());
        while (running) {
            String line = kb.nextLine();
            if (line.equals("/bye")) break;
            String payload = line.startsWith("/loss ") ? line : name + "|" + line;
            byte[] data = payload.getBytes(StandardCharsets.UTF_8);
            socket.send(new DatagramPacket(data, data.length, host, 5002));
        }
        running = false;
        socket.close();
    }
}