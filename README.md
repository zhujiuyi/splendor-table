# 璀璨宝石网页版

在浏览器里收集宝石、购买发展卡，用永久折扣积累声望。可以自己和电脑对弈，也可以邀请好友同桌。

[在线试玩](https://splendor.zhujiuyi.site/)

![大厅插画，铺在浅色桌面上的彩色宝石与金饰](./public/art/lobby.webp)

## 游玩方式

- **单人对战**是一名玩家与一名电脑对手对弈。进度自动保存在当前浏览器，下次打开可点「继续上局」。
- **好友房**支持 2–4 人。房主创建房间后可复制邀请链接或分享 6 位房间号。好友加入并准备后，由房主开局。
- **联机回合**每人每次有 60 秒行动，最后 20 秒显示倒计时。拿筹、支付、退筹和选贵族共用这次回合的时间。到时由电脑完成本回合并继续托管，玩家可点「接管」恢复操作。
- **断线与回房**使用原浏览器或首页的「返回房间」。临时掉线或暂回大厅后有 60 秒重连，当前回合的计时仍继续。任一时限先到，电脑使用原座位的筹码和牌继续玩。回房时如果电脑已经接手，须点「接管」。房间、牌局和控制状态保存在 SQLite 中。
- **主动离开**会立即将角色交给电脑，原回房凭证随之失效。其他玩家继续当前牌局。

有人达到 15 点声望时，打完当前轮再结算。拿宝石、预留或购买发展卡、贵族来访以及胜负判定，都可以从首页的「查看规则」了解。

## 本地运行

使用 **Node.js 22 LTS（22.13.0 或更高）**，或更新的 LTS 版本。房间服务使用 Node.js 内置的 `node:sqlite`。

在仓库根目录运行以下命令。

```sh
npm ci
npm run build
npm start
```

浏览器打开 [localhost:4174](http://localhost:4174/)。在同一局域网内联机时，房主使用好友也能访问的局域网地址打开游戏，再复制邀请链接。链接会使用房主当前访问的地址。

## 开发

前端使用 Vue 3、TypeScript 和 Vite，房间服务使用 Node.js、Express、Socket.IO 和 SQLite。单人和联机共用 [游戏规则实现](./shared/game.ts)。

安装依赖后，在两个终端分别启动房间服务和 Vite。

```sh
npm run dev:server
```

```sh
npm run dev
```

打开 Vite 输出的地址，默认是 [localhost:5173](http://localhost:5173/)。开发服务器会将 `/socket.io` 请求转发到本机的 `4174` 端口。如果调整房间服务端口，同时修改 [Vite 的代理配置](./vite.config.ts)。

`npm run build` 会检查 TypeScript 类型并将网页构建到 `dist/`。`npm start` 同时提供构建后的网页和联机服务。

### 房间服务配置

| 环境变量 | 默认值 | 用途 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 服务监听地址 |
| `PORT` | `4174` | 服务监听端口 |
| `DATA_DIR` | 仓库目录下的 `data/` | 保存 `rooms.sqlite` 的目录 |

## 规则、数据与素材

- 游戏参考《璀璨宝石》（Splendor）基础版规则。[发行商规则书](https://cdn.svc.asmodee.net/production-spacecowboys/uploads/2025/10/SCSPL01EN_SPLENDOR_RULES_LIGHT.pdf)
- [牌库](./shared/data.ts) 包含 90 张发展卡和 10 位贵族。三个等级的发展卡分别有 40、30 和 20 张，卡牌数值经两份公开数据交叉核对。[实体卡照片与转录](https://github.com/anicolao/splendor) · [辅助核对牌表](https://github.com/bouk/splendimax/blob/master/Splendor%20Cards.csv)
- 大厅、模式插画、发展卡场景和贵族肖像均为本项目用 ImageGen 生成的素材，存放在 [`public/art/`](./public/art/)。发展卡按等级和折扣颜色共用场景，费用和分数由界面绘制。宝石图形采用矢量绘制，按钮音效由浏览器合成。[美术生成提示词](./美术生成提示词.md)
