import { createApp } from 'vue'
import App from './App.vue'
import { startAutoSync } from './lib/sync'
import './style.css'

createApp(App).mount('#app')
startAutoSync()
