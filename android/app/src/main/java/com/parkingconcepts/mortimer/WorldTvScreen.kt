package com.parkingconcepts.mortimer

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import java.util.UUID

@Composable
@androidx.media3.common.util.UnstableApi
internal fun WorldTvScreen(modifier: Modifier = Modifier, onStartTv: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val c = LocalMortimerColors.current; val scope = rememberCoroutineScope()
    val prefs = remember { context.getSharedPreferences("world_tv", Context.MODE_PRIVATE) }
    var catalog by remember { mutableStateOf<TvDirectory?>(null) }; var sources by remember { mutableStateOf(emptyList<TvPlaylist>()) }
    var services by remember { mutableStateOf(emptyList<TvGuestService>()) }
    var busy by remember { mutableStateOf(false) }; var ready by remember { mutableStateOf(false) }; var error by remember { mutableStateOf<String?>(null) }
    var query by rememberSaveable { mutableStateOf("") }; var country by rememberSaveable { mutableStateOf("") }; var language by rememberSaveable { mutableStateOf("") }; var category by rememberSaveable { mutableStateOf("") }
    var view by rememberSaveable { mutableStateOf("channels") }; var favoritesOnly by rememberSaveable { mutableStateOf(false) }; var page by remember { mutableIntStateOf(0) }
    var favorites by remember { mutableStateOf(prefs.getStringSet("favorites", emptySet()).orEmpty().toSet()) }; var pins by remember { mutableStateOf(prefs.getStringSet("services", emptySet()).orEmpty().toSet()) }
    var chooser by remember { mutableStateOf("") }; var playlistUrl by rememberSaveable { mutableStateOf("") }; var saving by remember { mutableStateOf(false) }
    var sort by rememberSaveable { mutableStateOf("Favorites first") }
    var onlyChecked by rememberSaveable { mutableStateOf(false) }
    var layout by rememberSaveable { mutableStateOf(prefs.getString("layout", "Grid") ?: "Grid") }
    var recent by remember { mutableStateOf(tvStrings(runCatching { org.json.JSONArray(prefs.getString("recent", "[]")) }.getOrNull())) }
    suspend fun refresh() {
        if (busy) return
        busy = true; error = null
        try {
            val next = WorldTvStore.download(context)
            try { withContext(Dispatchers.IO) { WorldTvStore.save(context, next) } }
            catch (cancel: CancellationException) { throw cancel }
            catch (_: Exception) { error = "Directory loaded for this session, but could not be saved. Check available device storage." }
            catalog = next
        } catch (cancel: CancellationException) { throw cancel }
        catch (failure: Exception) { error = failure.message ?: "Could not load TV. Check your connection and retry." }
        finally { busy = false }
    }
    LaunchedEffect(Unit) {
        try { withContext(Dispatchers.IO) { WorldTvStore.load(context) }.let { catalog = it } }
        catch (cancel: CancellationException) { throw cancel }
        catch (_: Exception) { error = "The saved TV directory could not be read. Refresh to rebuild it; original files are preserved." }
        try { sources = withContext(Dispatchers.IO) { WorldTvStore.sources(context) }; services = withContext(Dispatchers.IO) { WorldTvStore.services(context) } }
        catch (cancel: CancellationException) { throw cancel }
        catch (_: Exception) { error = "Some saved TV sources could not be loaded. Their files have been preserved." }
        ready = true
        val revision = withContext(Dispatchers.IO) { WorldTvStore.sourceRevision(context) }
        if (catalog == null || catalog!!.updatedAt < revision || System.currentTimeMillis() - catalog!!.updatedAt > 24 * 3600_000) refresh()
    }
    suspend fun importText(name: String, text: String, base: String? = null) {
        require(sources.size < 20) { "You can save up to 20 playlists." }
        val id = UUID.randomUUID().toString()
        val channels = withContext(Dispatchers.Default) { parseTvPlaylist(text, id, base) }
        val next = sources + TvPlaylist(id, name.take(200), channels)
        withContext(Dispatchers.IO) { WorldTvStore.saveSources(context, next) }
        sources = next; playlistUrl = ""; view = "channels"; query = ""; country = ""; language = ""; category = ""; favoritesOnly = false; onlyChecked = false
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !saving) scope.launch {
            saving = true; error = null
            try {
                val text = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytesLimited(2 * 1024 * 1024).toString(Charsets.UTF_8) } ?: throw java.io.IOException("Could not read this playlist.") }
                importText(uri.lastPathSegment?.substringAfterLast('/') ?: "Imported playlist", text)
            } catch (cancel: CancellationException) { throw cancel }
            catch (failure: Exception) { error = failure.message ?: "Playlist import failed." }
            finally { saving = false }
        }
    }
    val channels = remember(catalog, sources) { catalog?.channels.orEmpty() + sources.flatMap { it.channels } }
    val options = remember(channels, catalog) {
        mapOf("Country" to channels.map { it.country }.filter { it.isNotBlank() }.distinct().map { it to (catalog?.countries?.get(it) ?: it) }.sortedBy { it.second },
            "Language" to channels.flatMap { it.languages }.distinct().map { it to (catalog?.languages?.get(it) ?: it) }.sortedBy { it.second },
            "Category" to channels.flatMap { it.categories }.distinct().map { it to (catalog?.categories?.get(it) ?: it) }.sortedBy { it.second })
    }
    val results = remember(channels, query, country, language, category, favoritesOnly, favorites, sort, recent, onlyChecked) {
        val found = filterTvChannels(channels, query, country, language, category, favorites.takeIf { favoritesOnly }, catalog).filter { !onlyChecked || it.signals.any { s -> recentTvSample(s.checkedAt) } }
        fun rank(channel: TvChannel) = if (query.isBlank()) 0 else if (tvSearch(channel.name) == tvSearch(query)) 0 else if (tvSearch(channel.name).startsWith(tvSearch(query))) 1 else 2
        val primary = compareBy<TvChannel> { rank(it) }
        when (sort) { "Country" -> found.sortedWith(primary.thenBy { catalog?.countries?.get(it.country) ?: it.country }.thenBy { tvSearch(it.name) }); "A–Z" -> found.sortedWith(primary.thenBy { tvSearch(it.name) }); else -> found.sortedWith(primary.thenByDescending { it.id in favorites }.thenBy { recent.indexOf(it.id).takeIf { i -> i >= 0 } ?: 100 }.thenBy { tvSearch(it.name) }) }
    }
    LaunchedEffect(query, country, language, category, favoritesOnly, sort, onlyChecked) { page = 0 }
    val currentPage = page.coerceAtMost(((results.size - 1).coerceAtLeast(0)) / 60)
    fun external(url: String) { runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }.onFailure { error = "No browser is available to open the official service." } }
    fun watch(channel: TvChannel) { scope.launch {
        try {
            val token = withContext(Dispatchers.IO) { WorldTvStore.stage(context, channel) }
            recent = (listOf(channel.id) + recent.filter { it != channel.id }).take(30); prefs.edit().putString("recent", org.json.JSONArray(recent).toString()).apply()
            onStartTv(); context.startActivity(Intent(context, WorldTvActivity::class.java).putExtra("token", token).putExtra("language", language.ifBlank { runCatching { Locale.getDefault().isO3Language }.getOrDefault("eng") }))
        } catch (cancel: CancellationException) { throw cancel }
        catch (_: Exception) { error = "Could not start this channel. Check device storage and retry." }
    } }
    LazyColumn(modifier, verticalArrangement = Arrangement.spacedBy(12.dp), contentPadding = PaddingValues(bottom = 24.dp)) {
        item { Surface(shape = RoundedCornerShape(20.dp), color = c.panel) { Column(Modifier.padding(20.dp)) {
            Text("FREE / NO MUGEN ACCOUNT", color = c.accent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            Text("A window to the world.", color = c.text, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(vertical = 10.dp))
            Text("${channels.size} channels · ${options["Country"].orEmpty().size} countries · ${services.size} official services", color = c.text, fontSize = 13.sp)
            Text("Public signals and free digital channels. Live TV needs internet; availability varies by region and broadcaster.", color = c.muted, fontSize = 12.sp, modifier = Modifier.padding(top = 10.dp))
        } } }
        item { Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) { listOf("channels" to "Live channels", "services" to "Free services", "sources" to "My playlists").forEach { (id, label) -> FilterChip(selected = view == id, onClick = { view = id; query = "" }, label = { Text(label) }) } } }
        error?.let { message -> item { Text(message, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) } }
        if (view != "sources") item { OutlinedTextField(query, { query = it }, label = { Text("Search TV") }, placeholder = { Text(if (view == "channels") "Channel name, country or category" else "Free service name") }, singleLine = true, modifier = Modifier.fillMaxWidth()) }
        if (view == "channels") {
            item { Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("Country" to country, "Language" to language, "Category" to category).forEach { (label, value) -> OutlinedButton(onClick = { chooser = label }) { Text(options[label].orEmpty().firstOrNull { it.first == value }?.second ?: "All ${if (label == "Country") "countries" else if (label == "Category") "categories" else "languages"}") } }
                FilterChip(favoritesOnly, { favoritesOnly = !favoritesOnly }, label = { Text("♥ Favorites") })
                OutlinedButton(onClick = { chooser = "Sort" }) { Text(sort) }
                OutlinedButton(onClick = { layout = if (layout == "Grid") "List" else "Grid"; prefs.edit().putString("layout", layout).apply() }) { Text(layout) }
                FilterChip(category == "public", { category = if (category == "public") "" else "public" }, label = { Text("Public broadcasters") })
                FilterChip(onlyChecked, { onlyChecked = !onlyChecked }, label = { Text("Recently checked") })
            } }
            item { Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Text(if (!ready) "Restoring TV…" else if (busy) "Refreshing worldwide directory…" else "${results.size} channels", color = c.muted, modifier = Modifier.weight(1f)); TextButton(enabled = !busy && ready, onClick = { scope.launch { refresh() } }) { Text("Refresh") } } }
            item { Text("Directory: iptv-org + checked additions from Free-TV. Recent sample checks expire after 72 hours; availability may vary by region. ${catalog?.updatedAt?.let { java.text.DateFormat.getDateTimeInstance().format(java.util.Date(it)) }.orEmpty()}", color = c.muted, fontSize = 10.sp) }
            if (results.isEmpty() && ready && !busy) item { Text("No channels match. Clear filters or refresh when online.", color = c.muted); TextButton(onClick = { query = ""; country = ""; language = ""; category = ""; favoritesOnly = false; onlyChecked = false }) { Text("Clear filters") } }
            items(results.drop(currentPage * 60).take(60).chunked(if (layout == "List") 1 else 2), key = { row -> row.first().id }) { row -> Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                row.forEach { channel -> Surface(Modifier.weight(1f), shape = RoundedCornerShape(14.dp), color = c.panel) { Column(Modifier.padding(14.dp)) {
                    Text("▶  ${channel.name}", color = c.text, fontSize = 16.sp, fontWeight = FontWeight.Bold, modifier = Modifier.fillMaxWidth().clickable { watch(channel) })
                    Text("${tvCountryMarker(channel.country)} ${catalog?.countries?.get(channel.country) ?: channel.country.ifBlank { "My playlist" }}", color = c.muted, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
                    Text(channel.languages.map { catalog?.languages?.get(it) ?: it }.joinToString(" · ").ifBlank { "Language unspecified" }, color = c.muted, fontSize = 11.sp)
                    Text("${channel.signals.size} signals · ${channel.signals.map { it.quality }.distinct().take(3).joinToString(" / ")}", color = c.accent, fontSize = 10.sp, modifier = Modifier.padding(top = 6.dp))
                    channel.signals.map { it.checkedAt }.filter { recentTvSample(it) }.maxOrNull()?.let { checked -> Text("Sample checked ${java.text.DateFormat.getDateInstance().format(java.util.Date(checked))}", color = c.muted, fontSize = 10.sp) }
                    Row { TextButton(onClick = { watch(channel) }) { Text("Watch") }; TextButton(onClick = { favorites = if (channel.id in favorites) favorites - channel.id else favorites + channel.id; prefs.edit().putStringSet("favorites", favorites).apply() }) { Text(if (channel.id in favorites) "♥" else "♡") } }
                    if (channel.website.isNotBlank()) TextButton(onClick = { external(channel.website) }) { Text("Official site ↗", fontSize = 10.sp) }
                } } }; if (row.size == 1 && layout == "Grid") Spacer(Modifier.weight(1f))
            } }
            if (results.size > 60) item { Column { Text("${currentPage * 60 + 1}–${minOf(results.size, (currentPage + 1) * 60)} of ${results.size}", color = c.muted, fontSize = 11.sp); Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { OutlinedButton(enabled = currentPage > 0, onClick = { page = currentPage - 1 }) { Text("Previous page") }; OutlinedButton(enabled = (currentPage + 1) * 60 < results.size, onClick = { page = currentPage + 1 }) { Text("Next 60 channels") } } } }
        }
        if (view == "services") {
            item { Text("Free guest viewing on the provider’s official site. Regions, ads, age checks and individual program conditions apply. No paid subscriptions are connected.", color = c.muted, fontSize = 12.sp) }
            items(services.filter { tvSearch("${it.name} ${it.region} ${it.kind}").contains(tvSearch(query)) }.sortedByDescending { it.name in pins }, key = { it.name }) { service -> Surface(shape = RoundedCornerShape(14.dp), color = c.panel) { Column(Modifier.padding(18.dp)) {
                Text(service.kind, color = c.accent, fontSize = 10.sp); Text(service.name, color = c.text, fontSize = 21.sp, fontWeight = FontWeight.Bold); Text(service.region, color = c.muted, fontSize = 12.sp)
                Row { TextButton(onClick = { external(service.url) }) { Text("Open official player ↗") }; TextButton(onClick = { pins = if (service.name in pins) pins - service.name else pins + service.name; prefs.edit().putStringSet("services", pins).apply() }) { Text(if (service.name in pins) "♥ Pinned" else "♡ Pin") } }
            } } }
        }
        if (view == "sources") {
            item { Text("Your channel playlists", color = c.text, fontSize = 22.sp, fontWeight = FontWeight.Bold); Text("Add extended M3U files or public HTTPS URLs. Stored on this device. Up to 20 lists, 5,000 channels and 2 MB each.", color = c.muted, fontSize = 12.sp) }
            item { OutlinedTextField(playlistUrl, { playlistUrl = it }, label = { Text("M3U playlist URL") }, singleLine = true, modifier = Modifier.fillMaxWidth()); Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(enabled = !saving && ready && playlistUrl.isNotBlank(), onClick = { scope.launch { saving = true; error = null; try { val url = safeTvUrl(playlistUrl); require(url.isNotBlank()) { "Enter a valid HTTPS URL." }; importText(URIHost(url), WorldTvStore.downloadText(url, 2 * 1024 * 1024), url) } catch (cancel: CancellationException) { throw cancel } catch (failure: Exception) { error = failure.message ?: "Playlist import failed." } finally { saving = false } } }) { Text("Add URL") }
                OutlinedButton(enabled = !saving && ready, onClick = { filePicker.launch(arrayOf("*/*")) }) { Text("Import file") }
            }; if (saving) Text("Saving playlist…", color = c.muted) }
            items(sources, key = { it.id }) { source -> Surface(shape = RoundedCornerShape(12.dp), color = c.panel) { Column(Modifier.padding(16.dp)) { Text(source.name, color = c.text); Text("${source.channels.size} channels", color = c.muted); TextButton(enabled = !saving, onClick = { scope.launch { saving = true; try { val next = sources.filter { it.id != source.id }; withContext(Dispatchers.IO) { WorldTvStore.saveSources(context, next) }; sources = next; favorites = favorites.filterNot { it.startsWith(source.id + ":") }.toSet(); prefs.edit().putStringSet("favorites", favorites).apply() } catch (cancel: CancellationException) { throw cancel } catch (_: Exception) { error = "Could not remove this playlist. Its saved copy was kept." } finally { saving = false } } }) { Text("Remove playlist") } } } }
        }
    }
    if (chooser.isNotBlank()) {
        val label = chooser
        val choices = if (label == "Sort") listOf("Favorites first", "A–Z", "Country").map { it to it } else listOf("" to "All") + options[label].orEmpty()
        TvChoiceDialog(label, choices, onDismiss = { chooser = "" }) { code -> when (label) { "Country" -> country = code; "Language" -> language = code; "Category" -> category = code; "Sort" -> sort = code }; chooser = "" }
    }
}
private fun URIHost(url: String) = java.net.URI(url).host ?: "Imported playlist"
@Composable
internal fun TvChoiceDialog(title: String, choices: List<Pair<String, String>>, onDismiss: () -> Unit, onSelect: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    AlertDialog(onDismissRequest = onDismiss, title = { Text(title) }, text = { Column { OutlinedTextField(query, { query = it }, label = { Text("Search $title") }, singleLine = true); LazyColumn(Modifier.heightIn(max = 360.dp)) { items(choices.filter { tvSearch(it.second).contains(tvSearch(query)) }, key = { it.first }) { (code, name) -> TextButton(onClick = { onSelect(code) }, modifier = Modifier.fillMaxWidth()) { Text(name) } } } } }, confirmButton = { TextButton(onClick = onDismiss) { Text("Close") } })
}
