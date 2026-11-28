<script setup lang="ts">
import type { Tokens } from '../shared/game'

defineProps<{ color: keyof Tokens }>()
</script>

<template>
  <span class="board-gem" :data-color="color" aria-hidden="true" />
</template>

<style scoped>
.board-gem {
  position: relative;
  display: inline-block;
  flex: 0 0 auto;
  width: var(--gem-size, 1.15em);
  height: var(--gem-size, 1.15em);
  background: var(--gem-rim);
  clip-path: var(--gem-shape);
}

.board-gem::before,
.board-gem::after {
  position: absolute;
  inset: max(1px, 6%);
  content: '';
}

.board-gem::before {
  background: conic-gradient(
    from 35deg,
    var(--gem-base) 0% 19%,
    var(--gem-shade) 19% 42%,
    var(--gem-base) 42% 61%,
    var(--gem-shade) 61% 74%,
    var(--gem-light) 74% 92%,
    var(--gem-base) 92%
  );
  clip-path: var(--gem-shape);
}

.board-gem::after {
  background: linear-gradient(145deg, var(--gem-light), var(--gem-base) 75%, var(--gem-shade));
  clip-path: var(--gem-facet);
}

.board-gem[data-color='white'] {
  --gem-rim: #435467;
  --gem-base: #e6eff8;
  --gem-light: #fff;
  --gem-shade: #91a4b7;
  --gem-shape: polygon(20% 13%, 80% 13%, 100% 39%, 50% 98%, 0 39%);
  --gem-facet: polygon(30% 16%, 70% 16%, 78% 40%, 50% 82%, 22% 40%);
}

.board-gem[data-color='blue'] {
  --gem-rim: #164487;
  --gem-base: #2475cf;
  --gem-light: #8fd7ff;
  --gem-shade: #14539f;
  --gem-shape: polygon(50% 0%, 96% 50%, 50% 100%, 4% 50%);
  --gem-facet: polygon(50% 16%, 77% 50%, 50% 78%, 24% 50%);
}

.board-gem[data-color='green'] {
  --gem-rim: #12593f;
  --gem-base: #248a59;
  --gem-light: #90eeb5;
  --gem-shade: #126948;
  --gem-shape: polygon(24% 4%, 76% 4%, 96% 24%, 96% 76%, 76% 96%, 24% 96%, 4% 76%, 4% 24%);
  --gem-facet: polygon(29% 19%, 71% 19%, 81% 29%, 81% 71%, 71% 81%, 29% 81%, 19% 71%, 19% 29%);
}

.board-gem[data-color='red'] {
  --gem-rim: #79182c;
  --gem-base: #cb3948;
  --gem-light: #ff9f93;
  --gem-shade: #a72039;
  --gem-shape: polygon(50% 3%, 100% 91%, 0 91%);
  --gem-facet: polygon(50% 22%, 77% 76%, 23% 76%);
}

.board-gem[data-color='black'] {
  --gem-rim: #111419;
  --gem-base: #282e36;
  --gem-light: #66727e;
  --gem-shade: #0e1014;
  --gem-shape: polygon(19% 13%, 81% 13%, 100% 50%, 81% 87%, 19% 87%, 0 50%);
  --gem-facet: polygon(27% 24%, 73% 24%, 85% 50%, 73% 73%, 27% 73%, 15% 50%);
}

.board-gem[data-color='black']::after {
  background: linear-gradient(144deg, #bac5cf, #68737e 26%, #282e36 45%, #101318 78%, #3d4650);
}

.board-gem[data-color='gold'] {
  --gem-rim: #77501c;
  --gem-base: #db9d36;
  --gem-light: #ffdf8f;
  --gem-shade: #a7671e;
  --gem-shape: polygon(23% 17%, 77% 17%, 100% 84%, 0 84%);
  --gem-facet: polygon(28% 27%, 72% 27%, 82% 65%, 18% 65%);
}
</style>
