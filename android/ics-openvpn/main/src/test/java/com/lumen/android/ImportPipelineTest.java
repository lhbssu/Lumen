package com.lumen.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

import java.io.StringReader;

import de.blinkt.openvpn.VpnProfile;
import de.blinkt.openvpn.core.ConfigParser;

@RunWith(RobolectricTestRunner.class)
public class ImportPipelineTest {
    private static final String CONFIG = String.join("\n",
            "client",
            "dev tun",
            "proto udp",
            "remote 192.0.2.10 53",
            "resolv-retry infinite",
            "nobind",
            "remote-cert-tls server",
            "cipher AES-256-GCM",
            "<ca>",
            "-----BEGIN CERTIFICATE-----",
            "MIIBdummyCA",
            "-----END CERTIFICATE-----",
            "</ca>",
            "<cert>",
            "-----BEGIN CERTIFICATE-----",
            "MIIBdummyClient",
            "-----END CERTIFICATE-----",
            "</cert>",
            "<key>",
            "-----BEGIN PRIVATE KEY-----",
            "dummyKey",
            "-----END PRIVATE KEY-----",
            "</key>");

    @Test public void parsesInlineUdp53Profile() throws Exception {
        ConfigParser parser = new ConfigParser();
        parser.parseConfig(new StringReader(CONFIG));
        VpnProfile profile = parser.convertProfile();
        assertNotNull(profile);
        assertEquals(1, profile.mConnections.length);
        assertEquals("192.0.2.10", profile.mConnections[0].mServerName);
        assertEquals("53", profile.mConnections[0].mServerPort);
        assertTrue(profile.mConnections[0].mUseUdp);
        assertTrue(VpnProfile.isEmbedded(profile.mCaFilename));
        assertTrue(VpnProfile.isEmbedded(profile.mClientCertFilename));
    }

    @Test public void rejectsDangerousDirectives() {
        assertTrue(TransportPolicy.findDangerousDirectives("up /data/local/tmp/x.sh").contains("up"));
        assertTrue(TransportPolicy.findDangerousDirectives("plugin evil.so").contains("plugin"));
        assertTrue(TransportPolicy.findDangerousDirectives("management 127.0.0.1 1").contains("management"));
        assertTrue(TransportPolicy.findDangerousDirectives("remote 192.0.2.10 53").isEmpty());
    }
}
