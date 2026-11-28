<script setup lang="ts">
const route = useRoute()

// Rendered client-side only: the query (preview at, lang) is unknown at prerender time.
const src = ref<string | null>(null)
onMounted(() => {
  const params = new URLSearchParams()
  for (const name of ['at', 'lang']) {
    const value = route.query[name]
    if (typeof value === 'string' && value) params.set(name, value)
  }
  if ('debug' in route.query) params.set('debug', '')
  const query = params.toString()
  src.value = `/thanksgiving-app/hints.html${query ? `?${query}` : ''}`
})
</script>

<template>
  <div class="w-full flex flex-col h-screen">
    <div class="bg-gray-100 p-6 lg:block hidden">
      <h1 class="text-2xl font-bold mb-1">感恩節尋樹情報</h1>
      <p class="text-gray-700">
        派對限定的尋樹遊戲情報站：提示每 20 分鐘釋出一批，附倒數計時與任務簡報。內容機密，請勿外傳。
      </p>
    </div>
    <div class="flex-1 min-h-0 h-screen lg:h-auto">
      <iframe
        v-if="src"
        :src="src"
        class="w-full h-full border-0"
        title="感恩節尋樹情報"
        allowfullscreen
      />
    </div>
  </div>
</template>

<style scoped>
/* Add bottom margin to avoid copyright overlap */
.flex-1 {
  margin-bottom: 60px;
}
</style>
