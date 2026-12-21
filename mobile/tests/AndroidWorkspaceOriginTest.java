package com.biin.workspace.android;

public final class AndroidWorkspaceOriginTest {
    private static int checks;

    private static void check(boolean condition, String input) {
        if (!condition) throw new AssertionError(input);
        checks++;
    }

    private static void normalized(String input, String expected) {
        WorkspaceOrigin address = WorkspaceOrigin.parse(input);
        check(address != null && address.toString().equals(expected), input);
    }

    public static void main(String[] args) {
        normalized("studio.example.org", "https://studio.example.org");
        normalized(" https://STUDIO.Example.org:443/ ", "https://studio.example.org");
        normalized("studio.example.org:8443", "https://studio.example.org:8443");
        normalized("xn--bcher-kva.example", "https://xn--bcher-kva.example");

        String[] invalid = {
            "", "http://studio.example.org", "//studio.example.org", "localhost", "127.0.0.1",
            "0177.0000.0000.0001", "0x7f.0x00.0x00.0x01", "0x7f.1", "https://[::1]",
            "studio.example.org.", "studio..example.org", "-studio.example.org",
            "studio.example.org:0", "studio.example.org:65536", "studio.example.org:",
            "user:password@studio.example.org", "studio.example.org/path", "studio.example.org/#setup=test",
            "studio.example.org/?x=1", "studio.example.org\\redirect", "%73tudio.example.org", "studio.example.org//"
        };
        for (String input : invalid) check(WorkspaceOrigin.parse(input) == null, input);

        WorkspaceOrigin address = WorkspaceOrigin.parse("studio.example.org:8443");
        String[] allowed = {
            "https://studio.example.org:8443/ledger/access/",
            "https://studio.example.org:8443/ledger/#projects",
            "https://studio.example.org:8443/ledger/portal/"
        };
        String[] forbidden = {
            "https://studio.example.org/ledger/",
            "https://studio.example.org.evil.example:8443/ledger/",
            "https://user@studio.example.org:8443/ledger/",
            "http://studio.example.org:8443/ledger/",
            "https://studio.example.org:8443/admin/",
            "https://studio.example.org:8443/ledger/internal/summary",
            "https://studio.example.org:8443/ledger/%2e%2e/admin/"
        };
        for (String input : allowed) check(address.workspacePage(input), input);
        for (String input : forbidden) check(!address.workspacePage(input), input);
        System.out.println("PASS " + checks + " Android JVM workspace origin cases");
    }
}
