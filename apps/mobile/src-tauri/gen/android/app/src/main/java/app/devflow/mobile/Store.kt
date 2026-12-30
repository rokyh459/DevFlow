package app.devflow.mobile

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * chrome.storage on the phone: `local` in an encrypted file, since it holds the sign-ins, `session` in memory only.
 * Values are JSON text and stay as they came. The key is in Android's keystore and never leaves the phone.
 */
object Store {
    private const val KEY = "devflow-storage"
    private const val IV = 12
    private var file: AtomicFile? = null
    private val areas = mapOf("local" to LinkedHashMap<String, String>(), "session" to LinkedHashMap<String, String>())

    @Synchronized
    fun open(context: Context) {
        if (file != null) return
        val path = File(context.applicationContext.filesDir, "storage-local.bin")
        val opened = AtomicFile(path)
        if (path.exists()) try {
            val saved = JSONObject(String(decrypt(opened.readFully())))
            for (k in saved.keys()) areas.getValue("local")[k] = saved.getString(k)
        } catch (e: Exception) {
            // The key is gone (a restore onto another phone): the person signs in again. The old file is kept aside.
            Log.e("DevFlow", "The saved settings couldn't be read", e)
            path.renameTo(File(path.path + ".unreadable"))
        }
        file = opened
    }

    private fun area(name: String) = areas[name] ?: throw IllegalArgumentException("No storage area named $name.")

    @Synchronized
    fun get(area: String, keys: List<String>?): JSONObject {
        val map = area(area)
        val out = JSONObject()
        for (k in keys ?: map.keys.toList()) map[k]?.let { out.put(k, it) }
        return out
    }

    /** Sets and removes keys (null removes), saves, and returns what changed, as chrome.storage.onChanged tells it. */
    @Synchronized
    fun apply(area: String, items: Map<String, String?>): JSONObject {
        val map = area(area)
        val before = LinkedHashMap(map)
        val changes = JSONObject()
        for ((k, v) in items) {
            val old = map[k]
            if (old == v) continue
            if (v == null) map.remove(k) else map[k] = v
            changes.put(k, JSONObject().apply { old?.let { put("oldValue", it) }; v?.let { put("newValue", it) } })
        }
        if (area == "local" && changes.length() > 0) try {
            save(map)
        } catch (e: Exception) {
            // Not saved is not changed: what is in memory stays what is in the file.
            map.clear(); map.putAll(before)
            throw e
        }
        return changes
    }

    @Synchronized
    fun keys(area: String) = area(area).keys.toList()

    private fun save(map: Map<String, String>) {
        val target = file ?: throw IllegalStateException("The storage isn't open.")
        val bytes = encrypt(JSONObject(map).toString().toByteArray())
        val out = target.startWrite()
        try { out.write(bytes); target.finishWrite(out) } catch (e: Exception) { target.failWrite(out); throw e }
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
            generateKey()
        }
    }
    private fun encrypt(plain: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        return c.iv + c.doFinal(plain)
    }
    private fun decrypt(sealed: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV)) }
        return c.doFinal(sealed, IV, sealed.size - IV)
    }
}
