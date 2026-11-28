<script setup lang="ts">
import { computed } from 'vue'
import { Star } from 'lucide-vue-next'
import { COLORS, type Card } from '../shared/game'
import BoardGem from './BoardGem.vue'

const props = defineProps<{
  card: Card
  label: string
  affordable?: boolean
}>()

defineEmits<{ select: [] }>()

const costs = computed(() => COLORS.filter(color => props.card.cost[color] > 0))
const artRoot = new URL(`${import.meta.env.BASE_URL}art/`, document.baseURI).href
const art = computed(() => ({
  '--card-art': `url("${artRoot}card-${props.card.level}-${props.card.color}.webp")`,
  '--card-art-fallback': `url("${artRoot}card-${props.card.level}.webp")`,
}))
</script>

<template>
  <button
    class="development-card"
    :class="{ affordable }"
    :style="art"
    :aria-label="affordable ? `${label}，可购买` : label"
    type="button"
    @click="$emit('select')"
  >
    <span v-if="affordable" class="card-availability" aria-hidden="true">可购买</span>
    <span class="card-caption" aria-hidden="true">
      <span v-if="card.points" class="card-points"><Star :size="14" /> {{ card.points }}</span>
      <span class="card-reward"><BoardGem :color="card.color" /></span>
    </span>
    <span class="card-costs" aria-hidden="true">
      <span v-for="color in costs" :key="color" class="card-cost">
        <BoardGem :color="color" />{{ card.cost[color] }}
      </span>
    </span>
  </button>
</template>

<style scoped>
.development-card {
  --card-badge: #fff8e9;
  --card-badge-ink: #30261b;
  --card-badge-line: #a6987f;
  position: relative;
  isolation: isolate;
  container-type: inline-size;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: stretch;
  min-width: 0;
  min-height: var(--card-height, clamp(95px, 10.4vw, 128px));
  gap: 4px;
  padding: 7px;
  border: 1px solid #8a7a66;
  border-radius: 10px;
  background-color: #e5dac5;
  background-image: var(--card-art), var(--card-art-fallback);
  background-position: center;
  background-size: cover;
  color: var(--card-badge-ink);
  text-align: start;
  cursor: pointer;
  transition: border-color .15s ease, box-shadow .15s ease;
}

.development-card:hover {
  border-color: #66513d;
  box-shadow: inset 0 0 0 1px #fff8e9;
}

.development-card[type='button']:focus-visible {
  outline: 2px solid #80501b;
  outline-offset: 1px;
}

.development-card.affordable {
  --card-availability-ink: #075442;
  border-color: var(--card-availability-ink);
  box-shadow:
    inset 0 0 0 3px var(--card-availability-ink),
    inset 0 0 0 4px var(--card-badge);
}

.development-card.affordable:hover {
  --card-availability-ink: #00392d;
}

.card-availability {
  position: absolute;
  inset-block-start: 7px;
  inset-inline: 0;
  display: none;
  width: max-content;
  margin-inline: auto;
  padding: 3px 5px;
  border-radius: 4px;
  background: var(--card-availability-ink);
  color: #fff;
  font-size: .7rem;
  font-weight: 750;
  line-height: 1;
}

@container (min-width: 8.5rem) {
  .card-availability {
    display: block;
  }
}

.card-caption {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}

.card-reward,
.card-points {
  box-sizing: border-box;
  display: inline-flex;
  min-height: 32px;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px solid var(--card-badge-line);
  border-radius: 6px;
  background: var(--card-badge);
  line-height: 1;
  font-weight: 750;
}

.card-points {
  padding-inline: 5px;
  font-size: 1.15rem;
  font-variant-numeric: tabular-nums;
}

.card-points svg {
  flex: 0 0 auto;
  color: #80501b;
  fill: #f2c571;
}

.card-reward {
  --gem-size: 23px;
  width: 32px;
  margin-inline-start: auto;
}

.card-costs {
  --gem-size: 17px;
  box-sizing: border-box;
  display: flex;
  align-self: flex-start;
  flex-wrap: wrap;
  max-width: 100%;
  gap: 2px 6px;
  padding: 3px 5px;
  border: 1px solid var(--card-badge-line);
  border-radius: 5px;
  background: var(--card-badge);
  font-size: .9rem;
  line-height: 1;
}

.card-cost {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-height: 19px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

@container (max-width: 80px) {
  .card-reward,
  .card-points {
    min-height: 26px;
  }

  .card-reward {
    --gem-size: 19px;
    width: 26px;
  }

  .card-points {
    gap: 2px;
    padding-inline: 3px;
    font-size: .94rem;
  }

  .card-points svg {
    width: 12px;
    height: 12px;
  }

  .card-costs {
    --gem-size: 13px;
    gap: 2px;
    padding: 2px 1px;
    font-size: .71rem;
  }

  .card-cost {
    gap: 1px;
    min-height: 15px;
  }
}

@media (max-width: 590px) {
  .development-card {
    min-height: var(--card-height, 90px);
    padding: 4px;
    border-radius: 7px;
  }

  .card-reward,
  .card-points {
    min-height: 23px;
  }

  .card-reward {
    --gem-size: 16px;
    width: 23px;
  }

  .card-points {
    gap: 2px;
    padding-inline: 3px;
    font-size: .82rem;
  }

  .card-points svg {
    width: 11px;
    height: 11px;
  }
}

@container (max-width: 54px) {
  .card-caption {
    gap: 2px;
  }

  .card-reward {
    --gem-size: 14px;
    width: 19px;
  }

  .card-points {
    padding-inline: 2px;
  }

  .card-points svg {
    width: 10px;
    height: 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .development-card {
    transition: none;
  }
}
</style>
