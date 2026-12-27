package com.darwishtech.pass;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.spec.MGF1ParameterSpec;
import java.security.spec.X509EncodedKeySpec;

import javax.crypto.Cipher;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;

/**
 * RSA keys in the Android Keystore that seal small secrets on the phone. Sealing uses only the
 * public key, so it never asks the user for anything. Opening needs the private key, which the
 * Keystore releases only after the check chosen when the key was made.
 */
public final class KeystoreRsa {
    private static final String RSA = "RSA/ECB/OAEPPadding";
    // The Keystore supports MGF1 with SHA-1 on every version, so both sides use it.
    private static final OAEPParameterSpec OAEP =
            new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT);

    private KeystoreRsa() {}

    public static boolean exists(String alias) throws Exception {
        return keyStore().containsAlias(alias);
    }

    /** Settings every key here shares. The caller adds how the user has to unlock it. */
    public static KeyGenParameterSpec.Builder spec(String alias) {
        return new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(2048)
                .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
                .setUserAuthenticationRequired(true);
    }

    public static void create(KeyGenParameterSpec spec) throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore");
        g.initialize(spec);
        g.generateKeyPair();
    }

    /** At most 190 bytes, the limit of RSA-2048 with this padding. */
    public static byte[] seal(String alias, byte[] secret) throws Exception {
        PublicKey hw = keyStore().getCertificate(alias).getPublicKey();
        // A plain copy of the public key, so encrypting never needs the user.
        PublicKey pub = KeyFactory.getInstance(hw.getAlgorithm()).generatePublic(new X509EncodedKeySpec(hw.getEncoded()));
        Cipher rsa = Cipher.getInstance(RSA);
        rsa.init(Cipher.ENCRYPT_MODE, pub, OAEP);
        return rsa.doFinal(secret);
    }

    /** A cipher ready to open what was sealed; hand it to BiometricPrompt as the CryptoObject. */
    public static Cipher openCipher(String alias) throws Exception {
        PrivateKey key = (PrivateKey) keyStore().getKey(alias, null);
        if (key == null) throw new IllegalStateException("no key");
        Cipher rsa = Cipher.getInstance(RSA);
        rsa.init(Cipher.DECRYPT_MODE, key, OAEP);
        return rsa;
    }

    public static void delete(String alias) {
        try {
            keyStore().deleteEntry(alias);
        } catch (Exception ignored) {
            // nothing to delete
        }
    }

    private static KeyStore keyStore() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        return ks;
    }
}
