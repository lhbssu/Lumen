/*
 * Copyright (c) 2012-2022 Arne Schwabe
 * Distributed under the GNU GPL v2 with additional terms. For full terms see the file doc/LICENSE.txt
 */

package de.blinkt.openvpn.core;

import android.content.Context;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.security.GeneralSecurityException;

/*
 * Profiles live in the app-private sandbox. Running the upstream Keystore
 * wrapper needs the full UI flavor, so this build stores profile files
 * unencrypted at rest. Credentials are never written to logs.
 */
class ProfileEncryption {
    static void initMasterCryptAlias(Context context) {}

    static boolean encryptionEnabled() {
        return false;
    }

    static FileInputStream getEncryptedVpInput(Context context, File file) throws GeneralSecurityException, IOException {
        throw new GeneralSecurityException("profile encryption is not enabled in this build");
    }

    static FileOutputStream getEncryptedVpOutput(Context context, File file) throws GeneralSecurityException, IOException {
        throw new GeneralSecurityException("profile encryption is not enabled in this build");
    }
}
