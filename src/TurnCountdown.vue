<script setup lang="ts">
import { computed } from "vue";
import { Clock3 } from "lucide-vue-next";

const props = defineProps<{ seconds: number | null }>();
const announcement = computed(() => {
  if (props.seconds === null) return "";
  return props.seconds === 0 ? "回合时间已到，正在更新牌桌。" : "回合即将结束。";
});
</script>

<template>
  <div class="turn-countdown" :class="{ idle: seconds === null }">
    <span class="countdown-announcement" role="status">{{ announcement }}</span>
    <div v-if="seconds !== null" class="countdown-value" :class="{ expired: seconds === 0 }" role="timer">
      <Clock3 :size="16" aria-hidden="true" />
      <span>回合剩余 <strong>{{ seconds }}</strong> 秒</span>
    </div>
  </div>
</template>

<style scoped>
.turn-countdown {
  flex: 0 0 auto;
  width: fit-content;
  max-width: 100%;
}

.turn-countdown.idle,
.countdown-announcement {
  position: absolute;
}

.countdown-announcement {
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.countdown-value {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 9px;
  border: 1px solid #ddcba3;
  border-radius: 7px;
  background: #faf1dd;
  color: #68471b;
  font-size: .8rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.countdown-value strong {
  display: inline-block;
  min-width: 2ch;
  font-size: 1rem;
  text-align: center;
}

.countdown-value.expired {
  border-color: #d5a29b;
  background: #fcece7;
  color: #89352c;
}
</style>
