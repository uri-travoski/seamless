package au.sam.seamless

import java.io.File
import java.io.IOException
import java.io.OutputStream

/** Temporary copies opened by other apps. Downloads saved through Android's picker bypass this cache. */
object AttachmentCache {
    const val MAX_BYTES = 24L * 1024 * 1024
    private const val MAX_FILES = 12
    private const val MAX_AGE_MS = 24L * 60 * 60 * 1000

    @Synchronized
    fun write(cacheDir: File, filename: String, download: (OutputStream) -> Boolean): File? {
        val dir = File(cacheDir, "attachments")
        if (!dir.isDirectory && !dir.mkdirs()) return null
        val suffix = filename.replace(Regex("[^A-Za-z0-9._-]"), "_").takeLast(90).ifBlank { "attachment" }
        val file = try { File.createTempFile("mail-", "-$suffix", dir) } catch (_: IOException) { return null }
        val saved = try { file.outputStream().use(download) } catch (_: IOException) { false }
        if (!saved || file.length() > MAX_BYTES) {
            file.delete()
            return null
        }
        var bytes = file.length()
        var count = 1
        val cutoff = System.currentTimeMillis() - MAX_AGE_MS
        dir.listFiles().orEmpty().filter { it.isFile && it != file }.sortedByDescending { it.lastModified() }.forEach {
            if (it.lastModified() < cutoff || count >= MAX_FILES || bytes + it.length() > MAX_BYTES) it.delete()
            else { bytes += it.length(); count++ }
        }
        return file
    }

    @Synchronized
    fun clear(cacheDir: File) {
        File(cacheDir, "attachments").listFiles().orEmpty().filter { it.isFile }.forEach { it.delete() }
    }
}
