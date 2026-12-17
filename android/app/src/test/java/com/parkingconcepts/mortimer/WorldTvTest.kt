package com.parkingconcepts.mortimer

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [28])
class WorldTvTest {
    private val context get() = RuntimeEnvironment.getApplication()
    private fun data() = mapOf(
        "channels" to JSONArray("""[{"id":"one","name":"México Noticias","country":"MX","categories":["public"],"is_nsfw":false,"closed":null},{"id":"adult","name":"Adult","is_nsfw":true},{"id":"blocked","name":"Blocked","is_nsfw":false}]"""),
        "feeds" to JSONArray("""[{"channel":"one","id":"Spanish","name":"Spanish","languages":["spa"]},{"channel":"one","id":"English","languages":["eng"]}]"""),
        "streams" to JSONArray("""[{"channel":"one","feed":"Spanish","title":"Spanish feed","url":"https://tv.example/live.m3u8","quality":"1080p"},{"channel":"one","feed":"Spanish","url":"https://tv.example/private.m3u8","referrer":"https://required.example"},{"channel":"adult","url":"https://tv.example/adult"},{"channel":"blocked","url":"https://tv.example/blocked"}]"""),
        "countries" to JSONArray("""[{"code":"MX","name":"Mexico"}]"""), "languages" to JSONArray("""[{"code":"spa","name":"Spanish"}]"""), "categories" to JSONArray("""[{"id":"public","name":"Public"}]"""), "blocklist" to JSONArray("""[{"channel":"blocked"}]"""),
    )
    @Test fun currentMetadataFeedsJoinOnlyPlayableLanguagesAndExcludeRestrictedSignals() {
        val catalog = buildTvDirectory(data(), 123)
        assertEquals(1, catalog.channels.size); assertEquals(123L, catalog.updatedAt)
        val channel = catalog.channels.single(); assertEquals(listOf("spa"), channel.languages); assertEquals("Spanish feed", channel.signals.single().name); assertEquals("Mexico", catalog.countries["MX"])
        assertEquals(1, filterTvChannels(catalog.channels, "mexico noticias", "MX", "spa", "public").size)
        assertTrue(filterTvChannels(catalog.channels, "", language = "eng").isEmpty())
    }
    @Test fun unsafeCredentialsSchemesAndMixedContentAreRejected() {
        listOf("javascript:alert(1)", "file:///sdcard/test", "data:video/x", "http://tv.example/live", "https://user:secret@tv.example/live", "not a url").forEach { assertEquals("", safeTvUrl(it)) }
        assertEquals("https://tv.example/channels/live.m3u8", safeTvUrl("live.m3u8", "https://tv.example/channels/list.m3u"))
    }
    @Test fun playlistsHandleQuotedCommasUnicodeDuplicatesAndRestrictedHeaders() {
        val text = "\uFEFF#EXTM3U\r\n#EXTINF:-1 group-title=\"News, culture\" tvg-country=\"mx\",Canal México\r\nlive.m3u8\r\n#EXTINF:-1,Duplicate\nhttps://tv.example/live.m3u8\n#EXTINF:-1,Header\n#EXTVLCOPT:http-referrer=https://required.example\nhttps://tv.example/private\n#EXTINF:-1,Unsafe\njavascript:alert(1)"
        val result = parseTvPlaylist(text, "source", "https://tv.example/list.m3u")
        assertEquals(1, result.size); assertEquals("Canal México", result.single().name); assertEquals("MX", result.single().country); assertEquals(listOf("News, culture"), result.single().categories)
    }
    @Test fun playlistAndDirectoryLimitsRejectMalformedDataWithoutSilentlyReplacingTheCatalog() {
        assertThrows(IllegalArgumentException::class.java) { parseTvPlaylist("<html>Error</html>", "s") }
        assertThrows(IllegalArgumentException::class.java) { parseTvPlaylist("#EXTM3U\n#EXT-X-TARGETDURATION:6\nsegment.ts", "s") }
        assertThrows(IllegalArgumentException::class.java) { parseTvPlaylist("x".repeat(2 * 1024 * 1024 + 1), "s") }
        assertThrows(IllegalArgumentException::class.java) { buildTvDirectory(data() + ("streams" to JSONArray())) }
    }
    @Test fun catalogPlaylistsAndPlayerDescriptorsRoundTripIndependently() {
        val catalog = buildTvDirectory(data(), 456); val channel = catalog.channels.single()
        WorldTvStore.save(context, catalog); WorldTvStore.saveSources(context, listOf(TvPlaylist("saved", "My list", listOf(channel))))
        assertEquals(catalog, WorldTvStore.load(context)); assertEquals("My list", WorldTvStore.sources(context).single().name)
        val token = WorldTvStore.stage(context, channel); assertEquals(channel, WorldTvStore.staged(context, token)); WorldTvStore.releaseStage(context, token)
        assertThrows(IllegalArgumentException::class.java) { WorldTvStore.staged(context, "../../private") }
        assertEquals(catalog, WorldTvStore.load(context))
    }
    @Test fun languagesBeyondTheFirstTwelveSignalsRemainSelectable() {
        val signals = List(16) { TvSignal("https://tv.example/$it.m3u8", "$it", languages = listOf(if (it < 14) "ara" else "spa")) }
        assertEquals(14, TvChannel("id", "TV", signals = signals).preferred("spa"))
    }
    @Test fun servicesAreSharedOfficialHttpsDestinationsWithoutPaidSubscriptions() {
        val services = WorldTvStore.services(context)
        assertEquals(24, services.size); assertEquals(services.size, services.map { it.name }.distinct().size)
        services.forEach { assertTrue(it.url.startsWith("https://")); assertFalse(it.url.contains("@")) }
        assertFalse(services.any { it.name in listOf("Netflix", "Disney+", "Prime Video") })
    }
    @Test fun networkEntryRejectsAnUnsafeSourceBeforeOpeningAConnection() = runBlocking {
        try { WorldTvStore.downloadText("http://tv.example/list.m3u", 100); fail("Expected unsafe URL rejection") } catch (_: IllegalArgumentException) { }
    }
    @Test fun recentSamplePriorityRespectsLanguageAndExpiresWithoutRemovingSignals() {
        val now = System.currentTimeMillis()
        val channel = TvChannel("tv", "TV", signals = listOf(TvSignal("https://tv.example/0", "Default", languages = listOf("spa")), TvSignal("https://tv.example/1", "English", languages = listOf("eng"), checkedAt = now), TvSignal("https://tv.example/2", "Spanish", languages = listOf("spa"), checkedAt = now)))
        assertEquals(2, channel.preferred("spa")); assertEquals(1, channel.preferred("eng"))
        assertFalse(recentTvSample(now - 73 * 3600_000)); assertFalse(recentTvSample(now + 600_000))
        val old = channel.copy(signals = channel.signals.map { it.copy(checkedAt = now - 73 * 3600_000) })
        assertEquals(0, old.preferred("spa")); assertEquals(3, old.signals.size)
    }
    @Test fun alternativesDoNotRepeatOrChangeLanguageAndStopAfterThreeAttempts() {
        val channel = TvChannel("tv", "TV", signals = List(5) { TvSignal("https://tv.example/$it", "$it", languages = if (it == 1) listOf("eng") else listOf("spa")) })
        assertEquals(2, channel.nextSignal(0, setOf(0), "spa")); assertEquals(-1, channel.nextSignal(1, setOf(1), "spa")); assertEquals(-1, channel.nextSignal(0, setOf(0, 2, 3), "spa"))
        assertEquals(-1, channel.copy(signals = channel.signals.map { it.copy(languages = emptyList()) }).nextSignal(0, setOf(0), ""))
    }
    @Test fun futureAuditEvidenceDoesNotMarkAnUnverifiedStreamAsChecked() {
        val now = System.currentTimeMillis()
        val checked = JSONArray().put(JSONObject().put("url", "https://tv.example/live.m3u8").put("checkedAt", java.time.Instant.ofEpochMilli(now + 3600_000).toString()))
        assertEquals(0L, buildTvDirectory(data() + ("checks" to checked), now).channels.single().signals.single().checkedAt)
    }
}
