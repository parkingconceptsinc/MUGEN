package com.parkingconcepts.mortimer

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.text.Normalizer
import java.util.Locale

internal fun librarySearchText(value: String) = Normalizer.normalize(value, Normalizer.Form.NFD).replace(Regex("\\p{M}"), "").lowercase(Locale.ROOT).trim()
internal fun matchesLibraryItem(item: LibraryItem, query: String): Boolean {
    val text = librarySearchText("${item.title} ${item.artist} ${item.album} ${item.folder} ${item.format}")
    return librarySearchText(query).split(Regex("\\s+")).filter { it.isNotBlank() }.all { it in text }
}
internal data class LibrarySearchResult(val items: List<LibraryItem>, val total: Int)
internal fun searchNativeLibrary(library: List<LibraryItem>, query: String, kind: String = "", limit: Int = 60): LibrarySearchResult {
    val q = librarySearchText(query); if (q.isBlank()) return LibrarySearchResult(emptyList(), 0)
    val found = library.filter { (kind.isBlank() || it.kind == kind) && matchesLibraryItem(it, q) }
    fun rank(item: LibraryItem) = if (librarySearchText(item.title.substringBeforeLast('.')) == q) 0 else if (librarySearchText(item.title).startsWith(q)) 1 else 2
    return LibrarySearchResult(found.sortedWith(compareBy<LibraryItem> { rank(it) }.thenBy { librarySearchText(it.title) }).take(limit.coerceIn(0, 100)), found.size)
}
@Composable
internal fun LibrarySearchDialog(library: List<LibraryItem>, onDismiss: () -> Unit, onOpen: (LibraryItem) -> Unit, onGo: (String) -> Unit) {
    val c = LocalMortimerColors.current
    var query by remember { mutableStateOf("") }; var kind by remember { mutableStateOf("") }
    val focus = remember { FocusRequester() }; val result = remember(library, query, kind) { searchNativeLibrary(library, query, kind) }
    val sections = listOf("home" to "Home", "music" to "Music", "videos" to "Videos", "tv" to "World TV", "books" to "Books", "comics" to "Comics", "photos" to "Photos", "editor" to "Studio", "eq" to "Audio Lab", "settings" to "Settings")
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxWidth().widthIn(max = 760.dp).fillMaxHeight(.9f).padding(12.dp), shape = MaterialTheme.shapes.large, color = c.panel) {
            Column(Modifier.padding(18.dp)) {
                Row { Text("Search library", color = c.text, fontSize = 21.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f)); TextButton(onClick = onDismiss) { Text("Close") } }
                OutlinedTextField(query, { query = it }, label = { Text("Search your entire library") }, singleLine = true, modifier = Modifier.fillMaxWidth().focusRequester(focus))
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { listOf("" to "All", "audio" to "Music", "videos" to "Videos", "books" to "Books", "comics" to "Comics").forEach { (id, label) -> FilterChip(kind == id, { kind = id }, label = { Text(label) }) } }
                LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    item { Text(if (query.isBlank()) "Jump to a collection or search titles, artists, albums and folders." else "${result.total} results${if (result.total > 60) " · showing 60" else ""}", color = c.muted, fontSize = 12.sp) }
                    items(sections.filter { librarySearchText(it.second).contains(librarySearchText(query)) }, key = { "section:${it.first}" }) { (id, label) -> TextButton(onClick = { onDismiss(); onGo(id) }, modifier = Modifier.fillMaxWidth()) { Text("Open $label ↗") } }
                    items(result.items, key = { it.uri }) { item -> Column(Modifier.fillMaxWidth().clickable { onDismiss(); onOpen(item) }.padding(vertical = 12.dp)) {
                        Text(item.title, color = c.text, fontWeight = FontWeight.SemiBold, maxLines = 2)
                        Text(listOf(item.kind.replaceFirstChar { it.titlecase() }, item.artist, item.album, item.folder).filter { it.isNotBlank() }.joinToString(" · "), color = c.muted, fontSize = 11.sp, maxLines = 2)
                    } }
                    if (query.isNotBlank() && result.total == 0) item { Text("No media match. Try a title, artist or folder name.", color = c.muted, fontSize = 13.sp) }
                }
            }
        }
        LaunchedEffect(Unit) { focus.requestFocus() }
    }
}
