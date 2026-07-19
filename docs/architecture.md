# Streamable 架构

状态：v1 reference kernel。

## 1. 目标与核心不变量

Streamable 是一个 Effect-native、stream-driven 的前端 UI runtime。它保留 Elm 架构最重要的性质：一个组件只有一个状态所有者和一个提交顺序；同时不再发明第二套 `Cmd`、订阅或取消系统，而是直接使用 Effect 和 Stream。

核心不变量：

> View 可以描述 UI，handler 可以变换输入流，但二者都不能提交状态或直接修改 DOM。所有状态变化必须成为 `Update<State>`，由 runtime 的单一队列串行消费。所有外部结果也必须回到这条更新通道。

因此四种职责严格分离：

1. `view(state)` 构造一个 Effect View。
2. `handle(events, update)` 构造长生命周期的 Stream graph。
3. `Update<State>` 是同步、纯粹的状态 reducer。
4. Dom runtime 独占队列、fiber、状态、patch 和清理。

## 2. Monorepo 与依赖方向

```text
packages/
  core/
    src/Component.ts   renderer-independent component contract
    src/Update.ts      state transition algebra and lenses
    src/Task.ts        Effect result -> Update bridge
  dom/
    src/Component.ts   DOM-specialized Component.make
    src/Element.ts     callable Context services and live Context
    src/Event.ts       typed DOM event streams and targets
    src/VNode.ts       DOM VNode data
    src/Dom.ts         mount/runtime/lifecycle
    src/internal/
      domRenderer.ts   incremental DOM renderer
```

依赖只能是：

```text
@streamable/core  <-  @streamable/dom  <-  application
       ^
       +---------- future renderer packages
```

Core 不引用 `document`、`HTMLElement`、DOM event map 或 VNode。它的 Component 对 `View` 和 `Events` 都是泛型，因此未来的 terminal、canvas 或 native renderer 不需要反向依赖 Dom。

Dom 包重导出常用的 `Update` 和 `Task`，应用通常只需要从 `@streamable/dom` 导入。平台作者才需要直接依赖 `@streamable/core`。

## 3. Core Component 契约

Core 的真实契约是：

```ts
interface Component<
  State,
  View,
  Events,
  ViewError = never,
  ViewRequirements = never,
  HandleRequirements = never,
> {
  readonly initial: State;
  readonly view: (state: State) => Effect<View, ViewError, ViewRequirements>;
  readonly handle: (
    events: Events,
    update: Update.Maker<State>,
  ) => Stream<Update<State>, never, HandleRequirements>;
}
```

Dom 的 `Component.make` 将 `View` 固定为 `VNode`，将 `Events` 固定为 DOM `Events`，并从 view 返回值自动推导 error 和 service requirements。

Handler 的错误通道必须是 `never`。可恢复失败属于产品状态，必须显式映射为 Update；缺陷仍会由 runtime fault reporter 收集。

Initial state 是同步值。异步初始化应该诚实地进入模型，例如先使用 `{ _tag: "Loading" }`，再由 Effect 结果产生 Update。这会让 loading、failure、retry 和 cancellation 都可见。

## 4. Element 是 callable Context.Service

每个公开 HTML 构造器都是独立的 Context service：

```ts
Element.Button({ content: "Save" });
// Effect<VNode, never, Element.Button>
```

它同时满足两个接口：

```ts
interface ButtonTag extends Context.Service<
  Element.Button,
  ButtonImplementation
> {
  <Child>(
    props: ButtonProps<Child>,
  ): Effect<VNode, never, Element.Button | ChildRequirements<Child>>;
}
```

Effect 的 `Context.Service` 本身是 function object。Dom 在其外层使用一个透明的 callable proxy：函数调用被转换成 `service.use(implementation => implementation(props))`，而 Context key、Effect protocol、`use`、`useSync` 和 `context` 身份全部保留。

Dom 提供所有标签的默认实现：

```ts
Element.liveContext; // Context<Element.Services>
Element.live; // Layer<Element.Services>
```

父元素递归解析 child Views，并在类型上组合它们的 Requirements：

```ts
const view = Element.Div({
  content: [
    Element.P({ content: "Name" }),
    Element.Button({ content: "Save" }),
  ],
});

// Effect.Services<typeof view>
// = Element.Div | Element.P | Element.Button
```

这满足三个目的：

- API 保留直接、可嵌套的 `Element.Button(props)` 写法；
- Component 精确记录自己使用了哪些渲染能力；
- 测试、主题系统或其他 Dom implementation 可以替换服务。

覆盖一个服务时，从完整 Context 开始添加同 key 的新实现，再传给 mount：

```ts
const liveButton = Context.get(Element.liveContext, Element.Button);
const elementContext = Element.liveContext.pipe(
  Context.add(Element.Button, (props) =>
    liveButton({ ...props, data: { ...props.data, renderer: "custom" } }),
  ),
);

Dom.mount(root, App, { elementContext });
```

View Effect 是“描述构造 Effect”：正常工作仅包括读取 Context 和生成不可变 VNode。不要在 view 中启动请求、计时器、订阅、scope acquisition 或不可重复副作用；那些工作属于 handler Stream。类型系统能追踪依赖，但无法证明 Effect 的纯度，所以这是平台实现契约。

## 5. Runtime 数据流

```text
native DOM event                     external Effect / subscription
        |                                        |
        v                                        v
direct listener snapshots payload            handler Stream branches
        |                                        |
        +------------> event PubSub <-------------+
                             |
                             v
                    handle(events, update)
                             |
                             v
                      Stream<Update<State>>
                             |
                             v
                     unbounded update Queue
                             |
                       one serial consumer
                             |
              +--------------+----------------+
              |                               |
              v                               v
      reduce(latest State)             evaluate View Effect
                                              |
                                              v
                                      incremental DOM patch
                                              |
                                              v
                                   commit State + publish change
```

Queue 是唯一提交边界。不同 handler branches 可以并发，但 Update 总按到达队列的顺序、针对最新已提交状态执行。

Dom runtime 只给 View 提供 `Element.Services`。如果 View 还要求业务服务 `Theme`，或 handler 要求 `Api`，`Dom.mount` 的 Effect Requirements 会保留这些依赖：

```text
mount requirements
= HandleRequirements
| Exclude<ViewRequirements, Element.Services>
```

这阻止 Dom 错误地“提供”它并不拥有的业务能力。

## 6. Update 代数

Update 是带 brand 的纯 reducer，可附带 diagnostic label：

```ts
update.modify((state) => ({ ...state, count: state.count + 1 }), {
  label: "counter.increment",
});
```

| Constructor | 语义                        | 最多 render 次数 |
| ----------- | --------------------------- | ---------------- |
| `modify`    | 从最新 state 推导 state     | 1                |
| `set`       | 替换 state                  | 1                |
| `none`      | 明确不改变                  | 0                |
| `batch`     | 原子执行多个 reducers       | 1                |
| `focus`     | 通过 lens 提升子状态 Update | 1                |

Reducer 必须同步。异步 reducer 会读取 stale state、隐藏取消，并让提交顺序依赖 Promise timing。

State 按不可变值使用。Reducer 返回相同 reference 表示没有语义变化，runtime 会跳过 View、patch 和 change publication。

## 7. DOM 事件模型

元素显式声明哪些 native events 可以进入组件：

```ts
Element.Button({
  _id: "save",
  event: {
    click: {
      once: false,
      capture: false,
      passive: false,
      preventDefault: true,
      stopPropagation: false,
    },
  },
  content: "Save",
});
```

`true` 表示默认 listener options。`passive: true` 和 `preventDefault: true` 同时出现会被拒绝，因为浏览器不可能同时兑现二者。

三个 identity 不能混用：

| Identity | 用途                                     | 是否进入 DOM |
| -------- | ---------------------------------------- | ------------ |
| `_id`    | `events.on/click/input` 使用的逻辑事件源 | 否           |
| `key`    | sibling reconciliation identity          | 否           |
| `id`     | HTML label、anchor 和 CSS identity       | 是           |

字符串适合简短场景。Typed target 把 view 中的 element type 带入 event stream：

```ts
const query = Event.target<HTMLInputElement>("search.query");

Element.Input({ _id: query, event: { input: true } });

events.input(query).pipe(
  Stream.map((event) => event.value), // string
);
```

Runtime 在 native listener 内同步 snapshot `value` 和 `checked`。如果稍后才从 `currentTarget` 读取，排队后的 Stream 可能观察到另一次输入产生的新值。

Reference renderer 使用 direct listeners，而不是统一 delegation。这保留了 native `once`、capture、passive 和 non-bubbling event 语义。节点被复用时 listener record 也被复用，因此 render 不会重置 `once`。

## 8. Effect、任务与并发

Effect 工作属于 handler：

```ts
events.click(load).pipe(
  Stream.mapEffect(() =>
    Task.toUpdate(Api.load(), {
      onSuccess: (data) => update.modify((state) => ({ ...state, data })),
      onFailure: (error) => update.modify((state) => ({ ...state, error })),
    }),
  ),
);
```

`Task.toUpdate` 把 typed Effect failure 折叠回产品状态，输出错误通道为 `never` 的 Effect。

并发含义由使用位置选择：

| 意图           | Stream 表达式                              |
| -------------- | ------------------------------------------ |
| 保序、一次一个 | `Stream.mapEffect` 默认行为                |
| 最多 N 个并发  | `Stream.mapEffect(fn, { concurrency: N })` |
| 接受完成顺序   | 加 `{ unordered: true }`                   |
| 最新请求获胜   | `Stream.switchMap`                         |
| 合并独立事件族 | `Stream.merge` / `mergeAll`                |
| 收敛突发输入   | `Stream.debounce` / `throttle`             |

框架不增加第二个 command scheduler。Effect fibers 已经提供 cancellation、supervision、service、retry、timeout 和 scope。Unmount 会 interrupt 整棵 handler fiber tree。

## 9. 提交与失败语义

每个 Update 执行以下事务边界：

1. 读取最新 committed state。
2. 同步执行 reducer。
3. reference 未变化则停止。
4. 求值下一次 Effect View。
5. patch DOM。
6. 提交 state reference。
7. 发布 state change。

Reducer 或更新期 View 失败时，旧 state 仍是 committed state，fault 通过 `onFault` 报告，后续 Update 可以继续。

Patch 失败可能已经部分改变 host，因此它是 update queue 的 fatal fault：runtime 停止继续消费 Update，避免用不可信 DOM 树继续 patch。

Initial View、initial renderer mount 或 handler construction 失败会产生 typed `MountError`，并关闭已经创建的 scope、PubSub 和 Queue。Handler 运行期 defect 通过 `RuntimeFault` 报告。纯 interruption 是正常 shutdown，不报告 fault。

Fault 记录 phase、cause 和可选 update label。未来 logs、metrics、traces 或 devtools 都应从这个稳定 payload 适配，不改变组件语义。

## 10. 生命周期与所有权

一次 mount 独占：

- 一个 state Ref；
- 一个 replay=1 的 state PubSub；
- 一个 DOM-event PubSub；
- 一个 update Queue 和串行 consumer；
- 一棵 handler fiber tree；
- 一棵 mounted DOM tree；
- 一个可关闭 Effect Scope。

`Dom.mount` 返回显式 owned handle：

```ts
interface Mounted<State> {
  readonly state: Effect<State>;
  readonly changes: Stream<State>;
  readonly dispatch: (update: Update<State>) => Effect<boolean>;
  readonly unmount: Effect<void>;
}
```

Unmount 幂等：关闭 queue/PubSubs、interrupt fibers、移除 listeners，并移除 runtime 拥有的 DOM tree。Unmount 后 `dispatch` 返回 `false`。

`mountScoped` 把 handle 绑定到调用方 Scope。`run` 是长期程序；interrupt 它的 fiber 就会自动 unmount。

## 11. DOM reconciliation

Kernel 只有 Text 和 Element 两种 VNode；每个 VNode 精确拥有一个 DOM node。这让 ownership、移动和清理保持直接。

Renderer：

- 原地更新 text；
- tag 和 key 相同则复用 element；
- patch properties、attributes、style 和 listeners；
- unkeyed children 按位置 reconcile；
- keyed children 按 key 复用并移动；
- 拒绝重复 sibling keys；
- 从 live DOM 写入 controlled `value`、`checked`、`selected`；
- 拒绝 inline `on*`、`innerHTML`、`outerHTML` escape hatches。

稳定节点会保留 focus、selection、scroll ownership、native listener state 和 custom element state。`attrs` 是未被 typed convenience props 覆盖时的显式属性 escape hatch。

Fragment、portal、namespace、custom element 和 raw HTML 暂不进入 kernel。它们分别需要 node-range ownership、event scope、security 和 hydration 契约；只增加语法会留下含糊的生命周期。

## 12. 组合

默认组合方式是纯 view function：接收数据，返回 Effect View，父组件仍是唯一状态所有者。

状态拆分使用 lens 和 `Update.focus`：

```ts
const childLens: Update.Lens<Parent, Child> = {
  get: (parent) => parent.child,
  set: (parent, child) => ({ ...parent, child }),
};

const parentUpdate = Update.focus(childLens, childUpdate);
```

这就是显式的 Elm-style composition。

隔离的 nested component runtime 只适合真正需要独立 state、services 或 lifetime 的边界。它必须同时设计 component VNode、namespaced event source、key、child Scope、prop-change protocol 和 parent/child message bridge；v1 不提供不完整版本。

## 13. Scheduling 与 backpressure

当前 commit loop 对每个非空 Update 最多 render 一次。`Update.batch` 提供显式原子 batching。这是可预测的 baseline。

DOM event PubSub 和 update Queue 都是 unbounded：同步 browser listener 无法等待 Effect backpressure。高频语义工作必须由应用使用 debounce、throttle、switchMap 或有界并发控制。

未来 frame scheduler 可以在 animation frame 内按顺序 drain 当前 updates，再 patch 一次，但必须保持：

- 最终 state 相同；
- Update 顺序相同；
- fault attribution 不丢失；
- input 和 accessibility-sensitive 更新有明确 flush 策略。

在引入隐式 dropping 前，应先加入 queue depth、commit duration 和 slow-update diagnostics。

## 14. Accessibility、安全与信任边界

VNode content 默认成为 text node，因此浏览器自然 escape。Raw HTML 不接受。Inline event attributes 被拒绝，所有事件必须经过真实 listener。未来 unsafe HTML API 必须接收 branded trusted/sanitized value，而不是普通 string。

ARIA 和 `data-*` 使用显式 map。Accessibility 内容仍由应用负责；runtime 保证 native controls、稳定节点、同步 preventDefault 和可预测 focus preservation。

DOM input、network response、storage、worker message 和 hydration payload 都跨越 runtime trust boundary。TypeScript 不能验证运行时数据；应用必须 decode `unknown` 后才能构造更强的 domain state。

## 15. SSR、hydration 与第二 renderer

Core 已经与 renderer 无关，但 Dom VNode 目前属于 Dom 包。只有出现第二个真实 renderer 后，才有足够证据提取更通用的 public renderer interface。

SSR 包应依赖 Core，并选择复用 Dom VNode 或定义自己的 View service set。DOM hydration 需要：

- deterministic event-source/key markers；
- existing DOM walker；
- tag/key/shape validation；
- 明确 mismatch policy：strict、recover subtree 或 replace all；
- listener attachment ownership；
- pre-hydration event replay 的顺序、payload snapshot、内存界限与安全规则。

在这些契约完整前，不承诺 hydration event replay。

## 16. Devtools 与 observability

Update label 是稳定 hook。Development observer 可以记录：

- event source/type；
- update label；
- state version；
- reducer/view/patch duration；
- render count 和 queue depth；
- RuntimeFault。

State capture 必须 opt-in，因为 state 可能包含私密数据或不可序列化 resource。Time travel 需要用户提供 state codec 或保证 immutable serializable state。默认不能重放外部 Effect；devtools 只重放 committed state/updates，外部 Effect 必须 disabled 或 mocked。

## 17. 验证策略

每个架构保证必须有相应证据：

- TypeScript tests：target/element 关联、事件源必填、handler error=`never`、嵌套 View requirement union、Element callable-service 身份；
- runtime tests：快速事件串行化、native once、input snapshot、focus preservation、keyed reuse、fault isolation、Context override、unmount ownership；
- build tests：Core 和 Dom 独立生成 ESM、declarations、maps；
- browser acceptance：counter 的 click、step input、reset、focus 和 console；
- package-boundary audit：Core emitted JS 不得引用 Dom globals 或 `@streamable/dom`。

## 18. 演进顺序

1. Kernel：当前 Core、callable Element services、event stream、Update queue、scope、incremental renderer。
2. Event decoders：任意 payload snapshot 和 schema validation helpers。
3. Diagnostics：queue depth、commit timing、observer API。
4. Scheduling：可选 frame batching 和 explicit flush。
5. Composition：完整 isolated component VNode protocol。
6. Renderer breadth：SVG/namespaces、portal、custom elements。
7. SSR/hydration：deterministic markers 和 mismatch policies。
8. Devtools：trace integration、可选 state codec 和受控 replay。

每一步都必须保持核心不变量，并同时更新 type tests、runtime tests、lifecycle cancellation tests 和真实浏览器用例。

## 19. 明确不采用的方案

- 不把 callback event handlers 放进 View：它会绕过共享 Stream graph，并把 concurrency policy 散落到每个元素。
- 不暴露 mutable signal 作为 component state：native events 和 Effects 会失去单一提交顺序。
- 不允许 reducer 返回 Promise：它隐藏 cancellation 并制造 stale-state race。
- 不再设计一套 Cmd runtime：Effect/Stream 已覆盖 services、failures、fibers、scope、schedules 和 supervision。
- 不让 Core 持有 DOM VNode 或 DOM events：那会反转 package dependency，并阻止独立 renderer。
- 不把所有 HTML 标签合并成一个不可区分的 service：独立 callable services 才能精确追踪、替换和测试渲染能力。
