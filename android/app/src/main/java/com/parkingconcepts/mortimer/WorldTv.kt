package com.parkingconcepts.mortimer

import android.content.Context
import android.util.AtomicFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.text.Normalizer

internal data class TvSignal(val url: String, val name: String, val quality: String = "Auto", val languages: List<String> = emptyList(), val labels: List<String> = emptyList(), val checkedAt: Long = 0) {
    fun json() = JSONObject().put("url", url).put("name", name).put("quality", quality).put("languages", JSONArray(languages)).put("labels", JSONArray(labels)).put("checkedAt", checkedAt)
}
internal data class TvChannel(val id: String, val name: String, val country: String = "", val languages: List<String> = emptyList(), val categories: List<String> = emptyList(), val website: String = "", val signals: List<TvSignal>, val source: String = "") {
    fun json() = JSONObject().put("id", id).put("name", name).put("country", country).put("languages", JSONArray(languages)).put("categories", JSONArray(categories)).put("website", website).put("source", source).put("signals", JSONArray(signals.map { it.json() }))
    fun preferred(language: String): Int {
        val matches = signals.indices.filter { language in signals[it].languages }.ifEmpty { signals.indices.toList() }
        return matches.firstOrNull { recentTvSample(signals[it].checkedAt) } ?: matches.firstOrNull() ?: 0
    }
    fun nextSignal(current: Int, tried: Set<Int>, language: String): Int {
        if (tried.size >= 3) return -1
        val selectedLanguages = signals.getOrNull(current)?.languages.orEmpty()
        val wanted = if (language in selectedLanguages) listOf(language) else selectedLanguages
        if (wanted.isEmpty()) return -1
        val candidates = signals.indices.filter { it != current && it !in tried && signals[it].languages.any { lang -> lang in wanted } }
        return candidates.firstOrNull { recentTvSample(signals[it].checkedAt) } ?: candidates.firstOrNull() ?: -1
    }
}
internal fun recentTvSample(at: Long, now: Long = System.currentTimeMillis()) = at > 0 && at <= now + 300_000 && now - at < 72 * 3600_000
internal data class TvDirectory(val channels: List<TvChannel>, val countries: Map<String, String>, val languages: Map<String, String>, val categories: Map<String, String>, val updatedAt: Long) {
    fun json() = JSONObject().put("schema", 2).put("channels", JSONArray(channels.map { it.json() })).put("countries", JSONObject(countries)).put("languages", JSONObject(languages)).put("categories", JSONObject(categories)).put("updatedAt", updatedAt)
}
internal data class TvPlaylist(val id: String, val name: String, val channels: List<TvChannel>) {
    fun json() = JSONObject().put("id", id).put("name", name).put("channels", JSONArray(channels.map { it.json() }))
}
internal data class TvGuestService(val name: String, val region: String, val url: String, val kind: String)
internal fun tvStrings(array: JSONArray?): List<String> = (0 until (array?.length() ?: 0)).mapNotNull { array?.opt(it) as? String }.take(80)
private fun tvObjects(array: JSONArray): List<JSONObject> {
    require(array.length() <= 100_000) { "Invalid TV directory response." }
    return (0 until array.length()).mapNotNull { array.optJSONObject(it) }
}
internal fun safeTvUrl(value: String, base: String? = null): String {
    if (value.isBlank() || value.length > 8192) return ""
    return runCatching {
        val uri = if (base == null) URI(value.trim()) else URI(base).resolve(value.trim())
        if (uri.scheme != "https" || uri.host.isNullOrBlank() || uri.rawUserInfo != null) "" else uri.toASCIIString()
    }.getOrDefault("")
}
internal fun tvSearch(value: String) = Normalizer.normalize(value, Normalizer.Form.NFD).replace(Regex("\\p{M}"), "").lowercase(java.util.Locale.ROOT)
internal fun filterTvChannels(channels: List<TvChannel>, query: String, country: String = "", language: String = "", category: String = "", favorites: Set<String>? = null, names: TvDirectory? = null): List<TvChannel> {
    val terms = tvSearch(query).split(Regex("\\s+")).filter { it.isNotBlank() }
    return channels.filter { c -> (country.isBlank() || c.country == country) && (language.isBlank() || language in c.languages) && (category.isBlank() || category in c.categories) && (favorites == null || c.id in favorites) && terms.all { it in tvSearch("${c.name} ${c.country} ${names?.countries?.get(c.country).orEmpty()} ${c.languages.joinToString(" ") { names?.languages?.get(it) ?: it }} ${c.categories.joinToString(" ") { names?.categories?.get(it) ?: it }}") } }
}
internal fun tvCountryMarker(code: String) = if (code.matches(Regex("[A-Z]{2}"))) code.map { String(Character.toChars(it.code + 127397)) }.joinToString("") else "◎"
internal fun buildTvDirectory(data: Map<String, JSONArray>, now: Long = System.currentTimeMillis()): TvDirectory {
    fun rows(key: String) = tvObjects(requireNotNull(data[key]) { "Missing TV metadata: $key" })
    val blocked = rows("blocklist").map { it.optString("channel") }.toSet()
    val feedRows = rows("feeds")
    val feeds = feedRows.associateBy { "${it.optString("channel")}/${it.optString("id")}" }
    val channelLanguages = feedRows.groupBy { it.optString("channel") }.mapValues { entry -> entry.value.flatMap { tvStrings(it.optJSONArray("languages")) }.distinct() }
    val rawSignals = rows("streams").groupBy { it.optString("channel") }
    val checked = tvObjects(data["checks"] ?: JSONArray()).mapNotNull { row ->
        val time = runCatching { java.time.Instant.parse(row.optString("checkedAt")).toEpochMilli() }.getOrDefault(0)
        if (recentTvSample(time, now)) row.optString("url") to time else null
    }.toMap()
    val channels = rows("channels").associateBy { it.optString("id") }.values.mapNotNull { row ->
        val id = row.optString("id"); val name = row.optString("name")
        if (id.isBlank() || name.isBlank() || row.opt("is_nsfw") != false || !row.isNull("closed") || id in blocked) return@mapNotNull null
        val signals = rawSignals[id].orEmpty().mapNotNull { s ->
            val url = safeTvUrl(s.optString("url")); val feed = feeds["$id/${s.optString("feed")}"]
            if (url.isBlank() || (!s.isNull("referrer") && s.optString("referrer").isNotBlank()) || (!s.isNull("user_agent") && s.optString("user_agent").isNotBlank())) null
            else TvSignal(url, s.optString("title").ifBlank { feed?.optString("name") ?: name }, s.optString("quality").ifBlank { "Auto" }, if (feed != null) tvStrings(feed.optJSONArray("languages")) else channelLanguages[id].orEmpty(), tvStrings(s.optJSONArray("labels")), checked[url] ?: 0)
        }.distinctBy { it.url }.take(128)
        if (signals.isEmpty()) null else TvChannel(id, name, row.optString("country"), signals.flatMap { it.languages }.distinct(), tvStrings(row.optJSONArray("categories")), safeTvUrl(row.optString("website")), signals)
    }.sortedBy { tvSearch(it.name) }
    require(channels.isNotEmpty()) { "The directory returned no compatible channels. Your previous catalog has been kept." }
    fun names(key: String, field: String) = rows(key).associate { it.optString(field) to it.optString("name") }.filter { it.key.isNotBlank() && it.value.isNotBlank() }
    return TvDirectory(channels, names("countries", "code"), names("languages", "code"), names("categories", "id"), now)
}
internal fun parseTvPlaylist(text: String, source: String, base: String? = null): List<TvChannel> {
    require(text.toByteArray().size <= 2 * 1024 * 1024) { "Playlist is larger than 2 MB." }
    require(text.trimStart().removePrefix("\uFEFF").startsWith("#EXTM3U")) { "Choose an extended M3U channel playlist." }
    require(!Regex("#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)").containsMatchIn(text)) { "This is a video stream, not a channel playlist." }
    var info = ""; var restricted = false
    val result = mutableListOf<TvChannel>(); val seen = hashSetOf<String>()
    for (raw in text.lineSequence()) {
        val line = raw.trim().removePrefix("\uFEFF")
        if (line.startsWith("#EXTINF:")) { info = line; restricted = false; continue }
        if (line.startsWith("#EXTVLCOPT:") || line.startsWith("#KODIPROP:")) { restricted = true; continue }
        if (line.isBlank() || line.startsWith('#')) continue
        val url = safeTvUrl(line, base)
        if (info.isBlank() || url.isBlank() || restricted || url in seen) { info = ""; continue }
        val attrs = Regex("([\\w-]+)=\"([^\"]*)\"").findAll(info).associate { it.groupValues[1] to it.groupValues[2] }
        var quoted = false; var comma = -1
        for (i in info.indices) { if (info[i] == '"') quoted = !quoted; if (info[i] == ',' && !quoted) { comma = i; break } }
        val name = (if (comma >= 0) info.substring(comma + 1).trim() else attrs["tvg-name"]).orEmpty().ifBlank { "Channel ${result.size + 1}" }.take(200)
        result += TvChannel("$source:${result.size}", name, attrs["tvg-country"].orEmpty().uppercase(java.util.Locale.ROOT), categories = listOfNotNull(attrs["group-title"]?.take(100)?.takeIf { it.isNotBlank() }), signals = listOf(TvSignal(url, name)), source = source)
        info = ""; seen += url
        if (result.size >= 5000) break
    }
    require(result.isNotEmpty()) { "No compatible HTTPS channels found. Login, DRM and special-header sources are unsupported." }
    return result
}
internal object WorldTvStore {
    private fun file(context: Context, name: String) = AtomicFile(File(File(context.filesDir, "world_tv").apply { mkdirs() }, name))
    private fun atomic(target: AtomicFile, text: String) {
        val out = target.startWrite()
        try { out.write(text.toByteArray()); target.finishWrite(out) } catch (error: Throwable) { target.failWrite(out); throw error }
    }
    private fun read(target: AtomicFile) = target.openRead().use { it.readBytesLimited(64 * 1024 * 1024).toString(Charsets.UTF_8) }
    private fun channel(row: JSONObject): TvChannel {
        val signals = tvObjects(row.getJSONArray("signals")).mapNotNull { s -> safeTvUrl(s.optString("url")).takeIf { it.isNotBlank() }?.let { TvSignal(it, s.optString("name"), s.optString("quality", "Auto"), tvStrings(s.optJSONArray("languages")), tvStrings(s.optJSONArray("labels")), s.optLong("checkedAt", 0)) } }.take(128)
        require(signals.isNotEmpty())
        return TvChannel(row.getString("id"), row.getString("name"), row.optString("country"), tvStrings(row.optJSONArray("languages")), tvStrings(row.optJSONArray("categories")), safeTvUrl(row.optString("website")), signals, row.optString("source"))
    }
    @Synchronized fun load(context: Context): TvDirectory? {
        val target = file(context, "catalog.json")
        if (!target.baseFile.exists() && !File(target.baseFile.path + ".bak").exists()) return null
        val row = JSONObject(read(target)); require(row.getInt("schema") == 2)
        fun names(key: String): Map<String, String> { val obj = row.getJSONObject(key); return obj.keys().asSequence().associateWith { obj.getString(it) } }
        return TvDirectory(tvObjects(row.getJSONArray("channels")).map(::channel), names("countries"), names("languages"), names("categories"), row.getLong("updatedAt"))
    }
    @Synchronized fun save(context: Context, directory: TvDirectory) = atomic(file(context, "catalog.json"), directory.json().toString())
    @Synchronized fun sources(context: Context): List<TvPlaylist> {
        val target = file(context, "playlists.json"); if (!target.baseFile.exists() && !File(target.baseFile.path + ".bak").exists()) return emptyList()
        return tvObjects(JSONArray(read(target))).take(20).map { TvPlaylist(it.getString("id"), it.getString("name"), tvObjects(it.getJSONArray("channels")).take(5000).map(::channel)) }
    }
    @Synchronized fun saveSources(context: Context, sources: List<TvPlaylist>) { require(sources.size <= 20); atomic(file(context, "playlists.json"), JSONArray(sources.map { it.json() }).toString()) }
    fun services(context: Context): List<TvGuestService> = context.assets.open("services.json").use { input -> tvObjects(JSONArray(input.readBytesLimited(128 * 1024).toString(Charsets.UTF_8))).map { TvGuestService(it.getString("name"), it.getString("region"), safeTvUrl(it.getString("url")), it.getString("kind")) } }
    fun stage(context: Context, channel: TvChannel): String {
        val token = java.util.UUID.randomUUID().toString()
        val folder = File(context.cacheDir, "tv_playback").apply { mkdirs() }
        // Only expired temporary descriptors owned by this feature are removed.
        folder.listFiles().orEmpty().filter { it.name.matches(Regex("[0-9a-f-]{36}\\.json")) && System.currentTimeMillis() - it.lastModified() > 24 * 60 * 60 * 1000 }.forEach { it.delete() }
        atomic(AtomicFile(File(folder, "$token.json")), channel.json().toString())
        return token
    }
    private fun stagedFile(context: Context, token: String): AtomicFile { require(java.util.UUID.fromString(token).toString() == token); return AtomicFile(File(File(context.cacheDir, "tv_playback"), "$token.json")) }
    fun staged(context: Context, token: String) = channel(JSONObject(read(stagedFile(context, token))))
    fun releaseStage(context: Context, token: String) = stagedFile(context, token).delete()
    suspend fun downloadText(value: String, limit: Int): String = withContext(Dispatchers.IO) {
        var url = safeTvUrl(value); require(url.isNotBlank()) { "Enter a valid HTTPS URL." }
        val job = currentCoroutineContext()
        for (hop in 0..5) {
            job.ensureActive()
            val connection = URL(url).openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false; connection.connectTimeout = 15_000; connection.readTimeout = 15_000; connection.useCaches = false
                val status = connection.responseCode
                if (status in listOf(301, 302, 303, 307, 308)) {
                    url = safeTvUrl(connection.getHeaderField("Location").orEmpty(), url)
                    require(url.isNotBlank()) { "The source redirected to an unsupported URL." }; continue
                }
                if (status !in 200..299) throw IOException("TV server returned $status. Try another signal or refresh later.")
                require(connection.contentLengthLong <= limit) { "TV source is too large." }
                return@withContext connection.inputStream.use { it.readBytesLimited(limit) { job.ensureActive() }.toString(Charsets.UTF_8) }
            } finally { connection.disconnect() }
        }
        throw IOException("Too many TV source redirects.")
    }
    fun sourceRevision(context: Context): Long {
        val additional = context.assets.open("additional-streams.json").use { JSONArray(it.readBytesLimited(2 * 1024 * 1024).toString(Charsets.UTF_8)) }
        val checks = context.assets.open("checked-signals.json").use { JSONObject(it.readBytesLimited(4 * 1024 * 1024).toString(Charsets.UTF_8)) }
        return (tvObjects(additional).map { it.optString("checkedAt") } + checks.optString("checkedAt")).maxOfOrNull { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrDefault(0) } ?: 0
    }
    suspend fun download(context: Context): TvDirectory = coroutineScope {
        val keys = listOf("channels", "feeds", "streams", "countries", "languages", "categories", "blocklist")
        val entries = keys.map { key -> async(Dispatchers.IO) { key to JSONArray(downloadText("https://iptv-org.github.io/api/$key.json", 12 * 1024 * 1024)) } }.awaitAll()
        val extras = withContext(Dispatchers.IO) { context.assets.open("additional-streams.json").use { JSONArray(it.readBytesLimited(2 * 1024 * 1024).toString(Charsets.UTF_8)) } }
        val checks = withContext(Dispatchers.IO) { context.assets.open("checked-signals.json").use { JSONObject(it.readBytesLimited(4 * 1024 * 1024).toString(Charsets.UTF_8)).getJSONArray("signals") } }
        withContext(Dispatchers.Default) {
            val data = entries.toMap().toMutableMap(); val streams = data.getValue("streams")
            for (i in 0 until extras.length()) {
                val extra = extras.getJSONObject(i); streams.put(extra)
                checks.put(JSONObject().put("url", extra.getString("url")).put("checkedAt", extra.getString("checkedAt")))
            }
            data["checks"] = checks; buildTvDirectory(data)
        }
    }
}
