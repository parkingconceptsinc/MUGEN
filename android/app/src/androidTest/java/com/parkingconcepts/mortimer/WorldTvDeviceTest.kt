package com.parkingconcepts.mortimer

import android.graphics.SurfaceTexture
import android.os.Bundle
import android.view.Surface
import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

@UnstableApi
@RunWith(AndroidJUnit4::class)
class WorldTvDeviceTest {
    @Test fun worldwideCatalogAndNativeHlsDecodeWorkWithoutAnAccountOrChangingTheLibrary() = runBlocking {
        val instrumentation = InstrumentationRegistry.getInstrumentation(); val context = instrumentation.targetContext
        require(context.packageName.endsWith(".preview")) { "Run this device check with -PdevicePreview=true." }
        val originalLibrary = LibraryStore.load(context)
        val catalog = withTimeout(90_000) { WorldTvStore.download(context) }
        assertTrue("Worldwide directory did not load", catalog.channels.size > 1000)
        assertTrue(catalog.channels.map { it.country }.distinct().size > 100)
        WorldTvStore.save(context, catalog); assertEquals(catalog, WorldTvStore.load(context))
        assertEquals(24, WorldTvStore.services(context).size)
        val channel = catalog.channels.first { it.id == "France24.fr" }
        val signal = channel.signals.first { "spa" in it.languages && "live.france24.com" in it.url }
        val rendered = CountDownLatch(1); val failure = AtomicReference<PlaybackException?>()
        var player: ExoPlayer? = null; var texture: SurfaceTexture? = null; var surface: Surface? = null
        try {
            instrumentation.runOnMainSync {
                texture = SurfaceTexture(false).apply { setDefaultBufferSize(320, 180) }; surface = Surface(texture)
                player = ExoPlayer.Builder(context).build().apply {
                    setAudioAttributes(AudioAttributes.DEFAULT, false); volume = 0f; setVideoSurface(surface)
                    addListener(object : Player.Listener {
                        override fun onRenderedFirstFrame() { rendered.countDown() }
                        override fun onPlayerError(error: PlaybackException) { failure.set(error); rendered.countDown() }
                    })
                    setMediaItem(MediaItem.Builder().setUri(signal.url).setMimeType(MimeTypes.APPLICATION_M3U8).build()); prepare(); play()
                }
            }
            assertTrue("Native HLS never rendered a frame", rendered.await(40, TimeUnit.SECONDS)); assertNull("HLS failed: ${failure.get()?.errorCodeName}", failure.get())
            instrumentation.runOnMainSync { assertTrue("Decoded video dimensions were missing", (player?.videoFormat?.width ?: 0) > 0) }
            assertEquals(originalLibrary, LibraryStore.load(context))
            instrumentation.sendStatus(0, Bundle().apply { putString("stream", "Native HLS rendered a Spanish France 24 frame with audio muted"); putInt("channels", catalog.channels.size); putInt("countries", catalog.channels.map { it.country }.distinct().size) })
        } finally { instrumentation.runOnMainSync { player?.release(); surface?.release(); texture?.release() } }
    }
}
