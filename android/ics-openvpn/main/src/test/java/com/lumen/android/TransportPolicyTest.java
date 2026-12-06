package com.lumen.android;

import org.junit.Test;
import java.util.Arrays;
import static org.junit.Assert.*;

public class TransportPolicyTest {
    @Test public void acceptsValidTransportAndPort() {
        assertEquals("UDP", TransportPolicy.normalizedProtocol("udp"));
        assertEquals("TCP", TransportPolicy.normalizedProtocol("TCP-CLIENT"));
        assertEquals(53, TransportPolicy.port(53));
        assertEquals(65535, TransportPolicy.port(65535));
    }
    @Test public void rejectsInvalidTransportAndPort() {
        assertThrows(IllegalArgumentException.class, () -> TransportPolicy.normalizedProtocol("udp6"));
        assertThrows(IllegalArgumentException.class, () -> TransportPolicy.port(0));
        assertThrows(IllegalArgumentException.class, () -> TransportPolicy.port(65536));
    }
    @Test public void ignoresInlineCertificateContents() {
        assertTrue(TransportPolicy.findDangerousDirectives("<ca>\nplugin bad.so\n</ca>").isEmpty());
        assertEquals(Arrays.asList("management"), TransportPolicy.findDangerousDirectives("management 127.0.0.1 1234"));
        assertEquals(Arrays.asList("up"), TransportPolicy.findDangerousDirectives("up /sdcard/script.sh"));
        assertEquals(Arrays.asList("script-security"), TransportPolicy.findDangerousDirectives("script-security 2"));
        assertTrue(TransportPolicy.findDangerousDirectives("remote 192.0.2.1 53\nproto udp").isEmpty());
    }
}
