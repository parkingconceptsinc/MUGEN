package com.parkingconcepts.mortimer

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [28])
class LibrarySearchTest {
    @Test fun multiWordAccentInsensitiveMatchingSpansCollectionsAndMetadata() {
        val song = LibraryItem("content://song", "Café del Mar.mp3", "audio", "audio", artist = "José González", album = "Night")
        val book = LibraryItem("content://book", "Earthsea.epub", "books", "epub", folder = "Úrsula Le Guin")
        assertTrue(matchesLibraryItem(song, "gonzalez cafe")); assertTrue(matchesLibraryItem(book, "ursula earthsea"))
        assertEquals(book, searchNativeLibrary(listOf(song, book), "ursula", "books").items.single())
        assertEquals(0, searchNativeLibrary(listOf(song, book), "ursula", "audio").total)
    }
    @Test fun globalResultsAreBoundedAndExactTitlesComeFirstWithoutChangingTheLibrary() {
        val library = List(100) { LibraryItem("content://$it", if (it == 99) "Night" else "Night $it", "audio", "audio") }
        val result = searchNativeLibrary(library, "night")
        assertEquals(100, result.total); assertEquals(60, result.items.size); assertEquals("Night", result.items.first().title); assertEquals("Night 0", library.first().title)
        assertTrue(searchNativeLibrary(library, "  ").items.isEmpty())
    }
    @Test fun malformedStoredProgressCannotBreakShelfLayoutAndFinishedLabelsUseTheSharedInterfaceLanguage() {
        val json = JSONObject().put("uri", "content://book").put("progress", "NaN").put("pages", -20).put("size", -1).put("openedAt", -1)
        val item = LibraryItem.fromJson(json)
        assertEquals(0f, item.progress, 0f); assertEquals(0, item.pages); assertEquals(0L, item.size); assertFalse(item.started)
        assertEquals(1f, LibraryItem.fromJson(json.put("progress", 9)).progress, 0f)
        assertEquals("Read", item.copy(progress = 1f).statusLabel)
    }
}
