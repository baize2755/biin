package com.biin.workspace.android;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import java.util.regex.Pattern;

final class WorkspaceOrigin {
    private static final Pattern DNS_LABEL = Pattern.compile("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?");
    private static final Pattern DNS_SUFFIX = Pattern.compile("[a-z][a-z0-9-]*");

    private final String hostname;
    private final int port;

    private WorkspaceOrigin(String hostname, int port) {
        this.hostname = hostname;
        this.port = port;
    }

    static WorkspaceOrigin parse(String input) {
        if (input == null) return null;
        String value = input.trim();
        if (value.isEmpty() || value.length() > 300) return null;
        if (!value.contains("://")) value = "https://" + value;
        URI uri = uri(value);
        if (uri == null || !secure(uri) || uri.getRawQuery() != null || uri.getRawFragment() != null
                || !(uri.getRawPath().isEmpty() || uri.getRawPath().equals("/"))) return null;
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        String[] labels = host.split("\\.", -1);
        if (host.length() > 253 || labels.length < 2
                || !DNS_SUFFIX.matcher(labels[labels.length - 1]).matches()) return null;
        for (String label : labels) if (!DNS_LABEL.matcher(label).matches()) return null;
        String authority = uri.getRawAuthority();
        int port = port(uri);
        if (uri.getPort() < 0 && !authority.equalsIgnoreCase(host)) return null;
        return new WorkspaceOrigin(host, port);
    }

    boolean contains(String value) {
        URI uri = uri(value);
        return uri != null && secure(uri)
                && hostname.equalsIgnoreCase(uri.getHost()) && port == port(uri);
    }

    boolean workspacePage(String value) {
        if (!contains(value)) return false;
        URI uri = uri(value);
        String path = uri.getRawPath();
        if (path.indexOf('%') >= 0 || !safePath(path)) return false;
        return path.equals("/ledger") || path.startsWith("/ledger/")
                || path.equals("/account") || path.startsWith("/account/");
    }

    boolean downloadPage(String value) {
        if (!contains(value)) return false;
        URI uri = uri(value);
        String path = uri.getPath();
        String raw = uri.getRawPath().toLowerCase(Locale.ROOT);
        return path.startsWith("/ledger/") && safePath(path)
                && !raw.contains("%2f") && !raw.contains("%5c") && !raw.contains("%25");
    }

    private static boolean safePath(String path) {
        if (path.contains("//") || path.indexOf('\\') >= 0 || path.indexOf(';') >= 0) return false;
        for (String segment : path.split("/")) if (segment.equals(".") || segment.equals("..")) return false;
        for (int index = 0; index < path.length(); index++) {
            if (Character.isISOControl(path.charAt(index))) return false;
        }
        String lower = path.toLowerCase(Locale.ROOT);
        return !lower.equals("/ledger/internal") && !lower.startsWith("/ledger/internal/")
                && !lower.equals("/ledger/admin") && !lower.startsWith("/ledger/admin/");
    }

    boolean ledgerPage(String value) {
        if (!contains(value)) return false;
        String path = uri(value).getRawPath();
        return path.equals("/ledger/") || path.equals("/ledger/index.html");
    }

    static boolean externalHttps(String value) {
        URI uri = uri(value);
        return uri != null && secure(uri);
    }

    private static boolean secure(URI uri) {
        int port = uri.getPort();
        return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null
                && uri.getRawUserInfo() == null && (port == -1 || port > 0 && port <= 65535);
    }

    private static int port(URI uri) {
        return uri.getPort() == -1 ? 443 : uri.getPort();
    }

    private static URI uri(String value) {
        if (value == null) return null;
        try { return new URI(value); }
        catch (URISyntaxException invalid) { return null; }
    }

    @Override public String toString() {
        return "https://" + hostname + (port == 443 ? "" : ":" + port);
    }
}
