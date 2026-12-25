package com.mimiplay.asmr;

import android.content.res.AssetManager;
import android.util.Log;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.BindException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tiny loopback-only static server used as a safety net when a device's WebView refuses
 * to serve the app through shouldInterceptRequest. Binding to 127.0.0.1 keeps it local
 * (no network access); a fixed preferred port keeps the IndexedDB origin stable.
 */
final class AssetServer {
    private static final String TAG = "MimiPlay";
    private final AssetManager assets;
    private ServerSocket server;
    private ExecutorService workers;
    private volatile boolean running;

    AssetServer(AssetManager assets) {
        this.assets = assets;
    }

    synchronized int start(int preferredPort) throws IOException {
        if (running && server != null) return server.getLocalPort();
        ServerSocket socket = null;
        try {
            socket = new ServerSocket();
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), preferredPort), 16);
        } catch (BindException busy) {
            Log.w(TAG, "Loopback port " + preferredPort + " is busy; using an ephemeral port", busy);
            if (socket != null) {
                try { socket.close(); } catch (IOException ignored) {}
            }
            socket = new ServerSocket();
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 16);
        }
        server = socket;
        running = true;
        workers = Executors.newCachedThreadPool();
        Thread accept = new Thread(this::acceptLoop, "mimi-assets");
        accept.setDaemon(true);
        accept.start();
        return server.getLocalPort();
    }

    synchronized void stop() {
        running = false;
        if (server != null) {
            try { server.close(); } catch (IOException ignored) {}
            server = null;
        }
        if (workers != null) {
            workers.shutdownNow();
            workers = null;
        }
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket client = server.accept();
                ExecutorService pool = workers;
                if (pool == null) {
                    client.close();
                    return;
                }
                pool.execute(() -> handle(client));
            } catch (IOException e) {
                if (running) Log.w(TAG, "Asset server accept failed", e);
            }
        }
    }

    private void handle(Socket client) {
        try (Socket socket = client) {
            socket.setSoTimeout(5000);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII));
            String requestLine = reader.readLine();
            if (requestLine == null) return;
            String header;
            do {
                header = reader.readLine();
            } while (header != null && !header.isEmpty());

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0];
            String target = parts[1];
            int query = target.indexOf('?');
            if (query >= 0) target = target.substring(0, query);
            String path;
            try {
                path = URLDecoder.decode(target, "UTF-8");
            } catch (Exception e) {
                path = target;
            }
            OutputStream out = socket.getOutputStream();

            if (!"GET".equals(method) && !"HEAD".equals(method)) {
                writeText(out, 405, "Method Not Allowed", "Method Not Allowed");
                return;
            }
            if (!path.startsWith(MainActivity.ASSET_PREFIX) || path.contains("..")) {
                writeText(out, 404, "Not Found", "Not Found");
                return;
            }
            String assetPath = path.substring(MainActivity.ASSET_PREFIX.length());
            if (assetPath.isEmpty() || assetPath.endsWith("/")) assetPath += "index.html";

            byte[] body;
            try (InputStream in = assets.open("www/" + assetPath)) {
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[16 * 1024];
                int read;
                while ((read = in.read(chunk)) != -1) buffer.write(chunk, 0, read);
                body = buffer.toByteArray();
            } catch (IOException e) {
                Log.w(TAG, "Loopback asset missing: www/" + assetPath, e);
                writeText(out, 404, "Not Found", "Not Found");
                return;
            }

            String mime = MainActivity.mimeOf(assetPath);
            String contentType = mime + (MainActivity.isTextualMime(mime) ? "; charset=utf-8" : "");
            String headers = "HTTP/1.1 200 OK\r\n"
                    + "Content-Type: " + contentType + "\r\n"
                    + "Content-Length: " + body.length + "\r\n"
                    + "Cache-Control: no-cache\r\n"
                    + "Connection: close\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.US_ASCII));
            if ("GET".equals(method)) out.write(body);
            out.flush();
        } catch (Exception e) {
            Log.w(TAG, "Asset server request failed", e);
        }
    }

    private void writeText(OutputStream out, int status, String reason, String body) {
        try {
            byte[] data = body.getBytes(StandardCharsets.UTF_8);
            String headers = "HTTP/1.1 " + status + " " + reason + "\r\n"
                    + "Content-Type: text/plain; charset=utf-8\r\n"
                    + "Content-Length: " + data.length + "\r\n"
                    + "Connection: close\r\n\r\n";
            out.write(headers.getBytes(StandardCharsets.US_ASCII));
            out.write(data);
            out.flush();
        } catch (IOException ignored) {}
    }
}
