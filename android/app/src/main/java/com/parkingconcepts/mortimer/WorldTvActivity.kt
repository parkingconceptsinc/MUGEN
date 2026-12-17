package com.parkingconcepts.mortimer

import android.app.PictureInPictureParams
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.util.Rational
import android.view.View
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay

@UnstableApi
class WorldTvActivity : ComponentActivity() {
    private var livePlayer: ExoPlayer? = null
    private val pipMode = mutableStateOf(false)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState); enableEdgeToEdge()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.getInsetsController(window, window.decorView).apply { systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; hide(WindowInsetsCompat.Type.systemBars()) }
        setContent { MortimerTheme(ThemePref.get(this), ThemePref.getPalette(this)) { Content() } }
    }
    @Composable private fun Content() {
        var channel by remember { mutableStateOf<TvChannel?>(null) }; var loadError by remember { mutableStateOf("") }
        LaunchedEffect(Unit) {
            try { channel = withContext(Dispatchers.IO) { WorldTvStore.staged(this@WorldTvActivity, intent.getStringExtra("token").orEmpty()) } }
            catch (cancel: CancellationException) { throw cancel }
            catch (_: Exception) { loadError = "The channel could not be restored. Close this player and select it again." }
        }
        if (channel == null) { Surface(Modifier.fillMaxSize(), color = Color.Black) { Column(Modifier.padding(24.dp).statusBarsPadding()) { Text(loadError.ifBlank { "Connecting to World TV…" }, color = Color.White); TextButton(onClick = { finish() }) { Text("Close") } } }; return }
        LiveChannel(channel!!)
    }
    @Composable private fun LiveChannel(channel: TvChannel) {
        val player = remember { ExoPlayer.Builder(this).build().apply { setAudioAttributes(AudioAttributes.DEFAULT, true); setHandleAudioBecomingNoisy(true); volume = 0f }.also { livePlayer = it } }
        var selected by remember { mutableIntStateOf(channel.preferred(intent.getStringExtra("language").orEmpty())) }
        var controls by remember { mutableStateOf(true) }; var error by remember { mutableStateOf("") }; var status by remember { mutableStateOf("Connecting…") }
        var view by remember { mutableStateOf<PlayerView?>(null) }; var chooser by remember { mutableStateOf("") }; var quality by remember { mutableStateOf("Auto") }; var muted by remember { mutableStateOf(true) }
        var tracks by remember { mutableStateOf(Tracks.EMPTY) }
        val language = intent.getStringExtra("language").orEmpty()
        val attempted = remember { mutableSetOf<Int>() }
        val activeMediaId = rememberUpdatedState("world-tv:${channel.id}:$selected")
        var automatic by remember { mutableStateOf(true) }
        val alternate = rememberUpdatedState<() -> Boolean>({
            val next = if (automatic && attempted.size < 3) channel.nextSignal(selected, attempted, language) else -1
            if (next >= 0) { status = "Trying signal ${next + 1} in the same language…"; selected = next; true } else false
        })
        val pip = pipMode.value
        LaunchedEffect(selected) {
            attempted += selected
            error = ""; status = "Connecting…"; quality = "Auto"
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_VIDEO).build()
            val url = channel.signals[selected].url
            val mime = if (Uri.parse(url).path.orEmpty().endsWith(".mp4", true)) MimeTypes.VIDEO_MP4 else if (Uri.parse(url).path.orEmpty().endsWith(".webm", true)) MimeTypes.VIDEO_WEBM else MimeTypes.APPLICATION_M3U8
            player.setMediaItem(MediaItem.Builder().setUri(url).setMimeType(mime).setMediaId("world-tv:${channel.id}:$selected").build()); player.prepare(); player.play()
            delay(25_000)
            if (player.playWhenReady && player.playbackState == Player.STATE_BUFFERING && !alternate.value()) error = "This signal is taking too long. Try another signal or Retry."
        }
        DisposableEffect(player) {
            val listener = object : Player.Listener {
                override fun onTracksChanged(value: Tracks) { tracks = value }
                override fun onPlaybackStateChanged(state: Int) { status = when (state) { Player.STATE_BUFFERING -> "Buffering…"; Player.STATE_READY -> "Live"; Player.STATE_ENDED -> "Signal ended"; else -> "Connecting…" } }
                override fun onPlayerError(failure: PlaybackException) { if (player.currentMediaItem?.mediaId == activeMediaId.value && player.playerError === failure && !alternate.value()) error = "This signal is unavailable here. Try another signal, Retry, or the official site. Regional or broadcaster restrictions may apply." }
            }
            player.addListener(listener)
            onDispose { player.removeListener(listener); player.release(); if (livePlayer === player) livePlayer = null }
        }
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            AndroidView(factory = { context -> PlayerView(context).apply {
                this.player = player; useController = true; controllerAutoShow = true; controllerShowTimeoutMs = 4000; controllerHideOnTouch = true
                setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { controls = it == View.VISIBLE }); setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING); setShowSubtitleButton(true); keepScreenOn = true; view = this
            } }, update = { updateVideoView(it, player, AspectRatioFrameLayout.RESIZE_MODE_FIT, chooser.isNotBlank()); it.useController = !pip; view = it }, onRelease = { it.setControllerVisibilityListener(null as PlayerView.ControllerVisibilityListener?); it.player = null; it.keepScreenOn = false }, modifier = Modifier.fillMaxSize())
            if (controls && !pip) Column(Modifier.align(Alignment.TopCenter).fillMaxWidth().background(Color(0xDC121218)).statusBarsPadding().displayCutoutPadding()) {
                Text(channel.name, color = Color.White, fontSize = 18.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp))
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    TextButton(onClick = { finish() }) { Text("Close") }
                    TextButton(onClick = { chooser = "Signal" }) { Text("Signals (${channel.signals.size})") }
                    TextButton(onClick = { chooser = "Quality" }) { Text("Quality · $quality") }
                    TextButton(onClick = { automatic = !automatic }) { Text(if (automatic) "Auto fallback on" else "Auto fallback off") }
                    TextButton(onClick = { player.seekToDefaultPosition(); player.play(); view?.showController() }) { Text("Go live") }
                    TextButton(onClick = { muted = !muted; player.volume = if (muted) 0f else 1f; view?.showController() }) { Text(if (muted) "Turn sound on" else "Mute") }
                    if (packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) TextButton(onClick = { runCatching { enterPictureInPictureMode(PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9)).build()) } }) { Text("Picture in picture") }
                    if (channel.website.isNotBlank()) TextButton(onClick = { player.pause(); runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(channel.website))) } }) { Text("Official site ↗") }
                }
                Text("$status · ${channel.signals[selected].name} · ${channel.signals[selected].quality}", color = Color.LightGray, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp))
            }
            if (error.isNotBlank() && !pip) Surface(Modifier.align(Alignment.Center).padding(24.dp), shape = MaterialTheme.shapes.large) { Column(Modifier.padding(20.dp)) { Text(error); Row { TextButton(onClick = { error = ""; attempted.clear(); attempted += selected; player.prepare(); player.play() }) { Text("Retry") }; TextButton(onClick = { chooser = "Signal" }) { Text("Change signal") }; TextButton(onClick = { finish() }) { Text("Close") } } } }
        }
        if (chooser == "Signal") TvChoiceDialog("Signal", channel.signals.mapIndexed { i, s -> i.toString() to "${s.name} · ${s.quality}${if (recentTvSample(s.checkedAt)) " · Sample checked" else ""}${if (s.labels.isNotEmpty()) " · ${s.labels.joinToString()}" else ""}" }, onDismiss = { chooser = "" }) { attempted.clear(); selected = it.toInt(); chooser = "" }
        if (chooser == "Quality") {
            val videoTracks = tracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO }.flatMap { group -> (0 until group.length).filter { group.isTrackSupported(it) }.map { group to it } }
            val choices = listOf("auto" to "Auto") + videoTracks.mapIndexed { i, pair -> i.toString() to pair.first.getTrackFormat(pair.second).let { if (it.height > 0) "${it.height}p" else "${it.bitrate / 1000} kbps" } }
            TvChoiceDialog("Quality", choices, onDismiss = { chooser = "" }) { code ->
                val builder = player.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                if (code != "auto") videoTracks.getOrNull(code.toInt())?.let { builder.addOverride(TrackSelectionOverride(it.first.mediaTrackGroup, it.second)) }
                player.trackSelectionParameters = builder.build(); quality = choices.firstOrNull { it.first == code }?.second ?: "Auto"; chooser = ""
            }
        }
    }
    override fun onStop() { super.onStop(); if (!isInPictureInPictureMode) livePlayer?.pause() }
    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) { super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig); pipMode.value = isInPictureInPictureMode }
    override fun onDestroy() { livePlayer?.release(); livePlayer = null; if (isFinishing) intent.getStringExtra("token")?.let { runCatching { WorldTvStore.releaseStage(this, it) } }; super.onDestroy() }
}
