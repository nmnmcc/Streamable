import type { Binding, DomEvent, Name, Options, TargetLike } from "../Event.js";
import { idOf, unsafeDomEvent } from "../Event.js";
import type { ElementVNode, Key, TextVNode, VNode } from "../VNode.js";

export type Dispatch = (event: DomEvent) => boolean;

interface ListenerRecord {
  readonly source: string;
  readonly options: Options;
  readonly listener: EventListener;
}

interface MountedText {
  readonly _tag: "Text";
  vnode: TextVNode;
  readonly node: Text;
}

interface MountedElement {
  readonly _tag: "Element";
  vnode: ElementVNode;
  readonly node: HTMLElement;
  children: Array<MountedNode>;
  readonly listeners: Map<Name, ListenerRecord>;
}

type MountedNode = MountedText | MountedElement;

export interface Tree {
  root: MountedNode;
  readonly dispatch: Dispatch;
  readonly document: Document;
}

const eventOptions = (binding: Binding): Options =>
  binding === true ? {} : binding;

const sameOptions = (left: Options, right: Options): boolean =>
  left.once === right.once &&
  left.capture === right.capture &&
  left.passive === right.passive &&
  left.preventDefault === right.preventDefault &&
  left.stopPropagation === right.stopPropagation;

const removeListener = (
  element: HTMLElement,
  name: Name,
  record: ListenerRecord,
): void => {
  element.removeEventListener(name, record.listener, {
    capture: record.options.capture ?? false,
  });
};

const addListener = (
  mounted: MountedElement,
  name: Name,
  binding: Binding,
  source: TargetLike<globalThis.Element>,
  dispatch: Dispatch,
): void => {
  const options = eventOptions(binding);
  const listener: EventListener = (nativeEvent) => {
    if (options.preventDefault === true) nativeEvent.preventDefault();
    if (options.stopPropagation === true) nativeEvent.stopPropagation();
    dispatch(unsafeDomEvent(source, name, nativeEvent, mounted.node));
  };
  mounted.node.addEventListener(name, listener, {
    capture: options.capture ?? false,
    passive: options.passive ?? false,
    once: options.once ?? false,
  });
  mounted.listeners.set(name, {
    source: idOf(source),
    options,
    listener,
  });
};

const patchListeners = (
  mounted: MountedElement,
  previous: ElementVNode | null,
  next: ElementVNode,
  dispatch: Dispatch,
): void => {
  const names = new Set<Name>();
  for (const name of Object.keys(previous?.events ?? {}))
    names.add(name as Name);
  for (const name of Object.keys(next.events)) names.add(name as Name);

  for (const name of names) {
    const nextBinding = next.events[name];
    const current = mounted.listeners.get(name);
    if (nextBinding === undefined) {
      if (current !== undefined) {
        removeListener(mounted.node, name, current);
        mounted.listeners.delete(name);
      }
      continue;
    }
    if (next.source === null) {
      throw new TypeError(`Event ${name} on <${next.tag}> has no _id`);
    }

    const nextOptions = eventOptions(nextBinding);
    if (
      current !== undefined &&
      current.source === idOf(next.source) &&
      sameOptions(current.options, nextOptions)
    ) {
      continue;
    }
    if (current !== undefined) {
      removeListener(mounted.node, name, current);
      mounted.listeners.delete(name);
    }
    addListener(mounted, name, nextBinding, next.source, dispatch);
  }
};

const propertyName = (name: string): string => {
  if (name === "className") return "class";
  if (name === "htmlFor") return "for";
  return name;
};

const controlledProperties = new Set(["value", "checked", "selected"]);

const removeProperty = (element: HTMLElement, name: string): void => {
  element.removeAttribute(propertyName(name));
  if (!(name in element)) return;

  const current = Reflect.get(element, name);
  if (typeof current === "boolean") {
    Reflect.set(element, name, false);
  } else if (controlledProperties.has(name)) {
    Reflect.set(element, name, "");
  }
};

const setProperty = (
  element: HTMLElement,
  name: string,
  value: unknown,
): void => {
  if (value === null || value === undefined || value === false) {
    removeProperty(element, name);
    return;
  }

  if (!name.includes("-") && name in element) {
    if (
      controlledProperties.has(name) &&
      Object.is(Reflect.get(element, name), value)
    ) {
      return;
    }
    Reflect.set(element, name, value);
    return;
  }

  element.setAttribute(propertyName(name), value === true ? "" : String(value));
};

const patchProperties = (
  element: HTMLElement,
  previous: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>,
): void => {
  const names = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const name of names) {
    const before = previous[name];
    const after = next[name];
    if (!controlledProperties.has(name) && Object.is(before, after)) {
      continue;
    }
    setProperty(element, name, after);
  }
};

const setStyle = (
  style: CSSStyleDeclaration,
  name: string,
  value: string | null | undefined,
): void => {
  if (name.startsWith("--") || name.includes("-")) {
    if (value === null || value === undefined) style.removeProperty(name);
    else style.setProperty(name, value);
    return;
  }
  Reflect.set(style, name, value ?? "");
};

const patchStyle = (
  element: HTMLElement,
  previous: ElementVNode["style"],
  next: ElementVNode["style"],
): void => {
  const names = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const name of names) {
    if (!Object.is(previous[name], next[name])) {
      setStyle(element.style, name, next[name]);
    }
  }
};

const mountNode = (
  vnode: VNode,
  document: Document,
  dispatch: Dispatch,
): MountedNode => {
  if (vnode._tag === "Text") {
    return {
      _tag: "Text",
      vnode,
      node: document.createTextNode(vnode.value),
    };
  }

  const element = document.createElement(vnode.tag);
  const mounted: MountedElement = {
    _tag: "Element",
    vnode,
    node: element,
    children: [],
    listeners: new Map(),
  };
  patchProperties(element, {}, vnode.properties);
  patchStyle(element, {}, vnode.style);
  patchListeners(mounted, null, vnode, dispatch);
  mounted.children = vnode.children.map((child) =>
    mountNode(child, document, dispatch),
  );
  for (const child of mounted.children) element.append(child.node);
  return mounted;
};

const disposeNode = (mounted: MountedNode): void => {
  if (mounted._tag === "Element") {
    for (const [name, record] of mounted.listeners) {
      removeListener(mounted.node, name, record);
    }
    mounted.listeners.clear();
    for (const child of mounted.children) disposeNode(child);
    mounted.children = [];
  }
  mounted.node.remove();
};

const assertUniqueKeys = (children: ReadonlyArray<VNode>): void => {
  const keys = new Set<Key>();
  for (const child of children) {
    if (child.key === null) continue;
    if (keys.has(child.key)) {
      throw new TypeError(`Duplicate sibling key: ${String(child.key)}`);
    }
    keys.add(child.key);
  }
};

const patchChildren = (
  mounted: MountedElement,
  nextVNodes: ReadonlyArray<VNode>,
  document: Document,
  dispatch: Dispatch,
): void => {
  assertUniqueKeys(nextVNodes);

  const keyed = new Map<Key, MountedNode>();
  const unkeyed: Array<MountedNode> = [];
  for (const child of mounted.children) {
    if (child.vnode.key === null) unkeyed.push(child);
    else if (keyed.has(child.vnode.key)) {
      throw new TypeError(`Duplicate mounted key: ${String(child.vnode.key)}`);
    } else {
      keyed.set(child.vnode.key, child);
    }
  }

  let unkeyedIndex = 0;
  const nextChildren: Array<MountedNode> = [];
  for (let index = 0; index < nextVNodes.length; index += 1) {
    const nextVNode = nextVNodes[index];
    if (nextVNode === undefined) continue;

    let previous: MountedNode | undefined;
    if (nextVNode.key === null) {
      previous = unkeyed[unkeyedIndex];
      unkeyedIndex += 1;
    } else {
      previous = keyed.get(nextVNode.key);
      keyed.delete(nextVNode.key);
    }

    const nextMounted =
      previous === undefined
        ? mountNode(nextVNode, document, dispatch)
        : patchNode(previous, nextVNode, document, dispatch);
    nextChildren.push(nextMounted);

    const nodeAtIndex = mounted.node.childNodes.item(index);
    if (nodeAtIndex !== nextMounted.node) {
      mounted.node.insertBefore(nextMounted.node, nodeAtIndex);
    }
  }

  for (let index = unkeyedIndex; index < unkeyed.length; index += 1) {
    const child = unkeyed[index];
    if (child !== undefined) disposeNode(child);
  }
  for (const child of keyed.values()) disposeNode(child);
  mounted.children = nextChildren;
};

const patchNode = (
  mounted: MountedNode,
  next: VNode,
  document: Document,
  dispatch: Dispatch,
): MountedNode => {
  if (mounted._tag === "Text" && next._tag === "Text") {
    if (mounted.vnode.value !== next.value) mounted.node.data = next.value;
    mounted.vnode = next;
    return mounted;
  }

  if (
    mounted._tag === "Element" &&
    next._tag === "Element" &&
    mounted.vnode.tag === next.tag &&
    mounted.vnode.key === next.key
  ) {
    const previous = mounted.vnode;
    patchProperties(mounted.node, previous.properties, next.properties);
    patchStyle(mounted.node, previous.style, next.style);
    patchListeners(mounted, previous, next, dispatch);
    patchChildren(mounted, next.children, document, dispatch);
    mounted.vnode = next;
    return mounted;
  }

  const replacement = mountNode(next, document, dispatch);
  mounted.node.replaceWith(replacement.node);
  disposeNode(mounted);
  return replacement;
};

export const mount = (
  host: globalThis.Element,
  vnode: VNode,
  dispatch: Dispatch,
): Tree => {
  const document = host.ownerDocument;
  const root = mountNode(vnode, document, dispatch);
  host.replaceChildren(root.node);
  return { root, dispatch, document };
};

export const patch = (tree: Tree, vnode: VNode): void => {
  tree.root = patchNode(tree.root, vnode, tree.document, tree.dispatch);
};

export const dispose = (tree: Tree): void => {
  disposeNode(tree.root);
};
