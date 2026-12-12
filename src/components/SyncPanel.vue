<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { sync, connect, resume, disconnect, syncNow, GOOGLE_CLIENT_ID } from '@/lib/sync'
import { preloadGoogle } from '@/lib/sync/drive'

const emit = defineEmits<{ back: [] }>()
const now = ref(Date.now())
let t: ReturnType<typeof setInterval>
onMounted(() => {
  t = setInterval(() => (now.value = Date.now()), 15_000)
  if (GOOGLE_CLIENT_ID) preloadGoogle()
})
onUnmounted(() => clearInterval(t))

const ago = computed(() => {
  if (!sync.lastSynced) return ''
  const s = Math.max(0, Math.round((now.value - sync.lastSynced) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  return m < 60 ? `${m} min ago` : new Date(sync.lastSynced).toLocaleString()
})

function stop() {
  if (confirm('Stop syncing on this device? Your recipes stay here and in Google Drive.')) void disconnect()
}
</script>

<template>
  <section class="sync-page">
    <button class="link" @click="emit('back')">← All recipes</button>
    <h2>Sync with Google Drive</h2>
    <p class="lead">
      Keep your recipes, favorites and pictures the same on all your devices. They are saved in a file called
      <strong>{{ sync.fileName }}</strong> in your Google Drive, and every device signed in to the same Google
      account reads and updates it automatically.
    </p>

    <div v-if="!GOOGLE_CLIENT_ID" class="notice">
      <strong>Not set up yet.</strong> Drive sync needs a Google sign-in ID for this website. The setup steps are in
      the project README.
    </div>

    <template v-else-if="!sync.enabled">
      <ol class="steps">
        <li>Tap <strong>Connect Google Drive</strong> and choose your Google account.</li>
        <li>Allow access. The app can only see the file it creates, not the rest of your Drive.</li>
        <li>Do the same on your other devices, with the same Google account.</li>
      </ol>
      <p class="hint">
        Anything already on this device is merged with what's in Drive, so nothing gets overwritten.
      </p>
      <button @click="connect">Connect Google Drive</button>
    </template>

    <template v-else>
      <div class="status-box" :class="sync.status">
        <template v-if="sync.status === 'syncing'">Syncing…</template>
        <template v-else-if="sync.status === 'synced'">✓ Up to date<span v-if="ago"> · synced {{ ago }}</span></template>
        <template v-else-if="sync.status === 'signin'">Google sign-in has expired (it lasts about an hour). Tap below to carry on syncing.</template>
        <template v-else-if="sync.status === 'error'">Sync failed: {{ sync.message }}</template>
      </div>
      <div class="actions left">
        <button v-if="sync.status === 'signin'" @click="resume">Sign in & sync</button>
        <button v-else :disabled="sync.status === 'syncing'" @click="syncNow">Sync now</button>
        <button class="ghost" @click="stop">Stop syncing on this device</button>
      </div>
      <p class="hint">
        Changes are sent to Drive a couple of seconds after you make them, and other devices pick them up when you
        open or return to the app. If you edit the same recipe on two devices before they sync, the latest edit wins.
      </p>
    </template>
    <p v-if="sync.message && sync.status !== 'error'" class="notice error">{{ sync.message }}</p>
  </section>
</template>
