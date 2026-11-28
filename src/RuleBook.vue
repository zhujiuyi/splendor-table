<script setup lang="ts">
import { ref } from "vue";
const tab = ref(0);
const tabs = ["基本玩法", "回合行动", "贵族与胜负"];
</script>
<template>
  <div class="rule-tabs" role="tablist">
    <button
      v-for="(name, i) in tabs"
      :key="name"
      role="tab"
      :aria-selected="tab === i"
      :class="{ selected: tab === i }"
      @click="tab = i"
    >
      {{ name }}
    </button>
  </div>
  <div class="rule-content" v-if="tab === 0">
    <h3>用发展卡建立永久折扣</h3>
    <p>
      从公共库存拿宝石，购买桌上的发展卡。每张买下的卡都能让这个颜色的费用永久减少
      1 枚，有些卡还带有声望分。
    </p>
    <p>例如已有 2 张蓝色卡，再买一张需要 2 蓝、1 绿的卡，只需支付 1 绿。</p>
    <h3>开局摆桌</h3>
    <p>
      三个等级分别翻出 4 张牌。2、3、4 人对局中，每色普通宝石分别有 4、5、7
      枚，黄金始终有 5 枚。贵族比玩家多 1 位。
    </p>
  </div>
  <div class="rule-content" v-else-if="tab === 1">
    <h3>每回合选择一项</h3>
    <ul>
      <li>
        <b>拿不同颜色</b> · 拿 3 种普通宝石各 1 枚，种类不足时按现有颜色拿。
      </li>
      <li><b>拿两枚同色</b> · 该颜色库存至少有 4 枚。</li>
      <li>
        <b>预留</b> · 拿走一张明牌或盲抽某级牌堆顶牌，同时领取库存中的 1
        枚黄金。最多保留 3 张。
      </li>
      <li>
        <b>购买</b> ·
        买一张市场牌或自己的预留牌。先抵扣，再付筹码。黄金可替代任意颜色。
      </li>
    </ul>
    <p>回合末最多保留 10 枚筹码，含黄金，超出时由你选择退回哪些。</p>
  </div>
  <div class="rule-content" v-else>
    <h3>贵族来访</h3>
    <p>
      已购发展卡的颜色与数量满足贵族要求，回合末可获得该贵族及 3
      分。符合多位时自选一位，每回合最多一位。
    </p>
    <h3>15 分触发最后一轮</h3>
    <p>
      所有人行动次数相同后结算。总声望最高者胜；同分时买牌更少者胜；仍然相同则共享胜利。
    </p>
  </div>
</template>
