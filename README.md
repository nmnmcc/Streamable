# Streamable

Streamable 是一个采用流式思维的 Effect 前端 UI 库。它借鉴 Elm 的单一状态所有者模型，但使用 Effect `Stream` 表达事件、并发、取消、服务和异步任务。

核心规则只有一条：

> 事件进入 Stream，handler 产出 `Update<State>`，只有 runtime 可以按顺序提交状态并 patch UI。

## Packages

```text
@streamable/core  <-  @streamable/dom  <-  application
```

- `@streamable/core`：与渲染平台无关的 `Component`、`Update`、`Task` 契约。
- `@streamable/dom`：HTML Element Context services、类型化 DOM 事件、增量 DOM renderer 和 runtime；同时重导出常用 Core API。

## Counter

```ts
import { Effect, Stream } from "effect";
import { Component, Dom, Element } from "@streamable/dom";

const Counter = Component.make(
  { count: 0 },
  ({ count }) =>
    Element.Div({
      content: [
        Element.P({ content: count }),
        Element.Button({ _id: "+", content: "+", event: { click: true } }),
        Element.Button({ _id: "-", content: "-", event: { click: true } }),
      ],
    }),
  (events, update) =>
    Stream.merge(
      events
        .click("+")
        .pipe(
          Stream.map(() =>
            update.modify((state) => ({ ...state, count: state.count + 1 })),
          ),
        ),
      events
        .click("-")
        .pipe(
          Stream.map(() =>
            update.modify((state) => ({ ...state, count: state.count - 1 })),
          ),
        ),
    ),
);

const root = document.querySelector("#app");
if (root !== null) Effect.runFork(Dom.run(root, Counter));
```

`Element.Button` 既是可调用的元素构造器，也是一个真正的 Effect `Context.Service`。它返回 Effect View，父元素自动组合所有子 View 的 service requirements；Dom runtime 在渲染时提供默认 `Element.liveContext`。

`_id` 是事件源，不是 DOM `id`，也不是 diff `key`。需要元素类型关联时使用 token：

```ts
import { Event } from "@streamable/dom";

const query = Event.target<HTMLInputElement>("search.query");
```

## Commands

```sh
yarn dev
yarn check
yarn test
yarn build
yarn build:example
yarn verify
```

完整的边界、生命周期、失败、并发、组合、SSR 与演进设计见 [docs/architecture.md](docs/architecture.md)。
