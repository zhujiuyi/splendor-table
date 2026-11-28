<script setup lang="ts">
import { onMounted, ref, onUnmounted } from "vue";
import { X } from "lucide-vue-next";
defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const overflow = document.body.style.overflow;
onMounted(() => {
  dialog.value?.showModal();
  document.body.style.overflow = "hidden";
});
onUnmounted(() => {
  document.body.style.overflow = overflow;
});
</script>
<template>
  <dialog
    class="modal"
    ref="dialog"
    :aria-label="title"
    @cancel.prevent="emit('close')"
    @click="
      (e) => {
        if (e.target === dialog) {
          const b = dialog!.getBoundingClientRect();
          if (
            e.clientX < b.left ||
            e.clientX > b.right ||
            e.clientY < b.top ||
            e.clientY > b.bottom
          )
            emit('close');
        }
      }
    "
  >
    <div class="modal-title">
      <h2>{{ title }}</h2>
      <button class="icon-button" aria-label="关闭" @click="emit('close')">
        <X :size="19" />
      </button>
    </div>
    <slot />
  </dialog>
</template>
