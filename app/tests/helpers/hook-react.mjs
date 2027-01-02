// Bản React tối giản cho kiểm thử: chạy hook và hiệu ứng của MỘT component rồi trả
// cây phần tử, không cần trình duyệt. Component con không được mở ra.
let slots = [], index = 0, dirty = false, effects = [];
export function reset() { slots = []; index = 0; dirty = false; effects = []; }
export const changed = () => dirty;
export function run(component) {
  index = 0; dirty = false;
  const tree = component({});
  for (const effect of effects.splice(0)) effect();
  return tree;
}
const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
export function useState(initial) {
  const at = index++;
  if (!(at in slots)) slots[at] = typeof initial === 'function' ? initial() : initial;
  return [slots[at], (next) => {
    const value = typeof next === 'function' ? next(slots[at]) : next;
    if (!Object.is(value, slots[at])) { slots[at] = value; dirty = true; }
  }];
}
export function useRef(initial) { const at = index++; return slots[at] ??= { current: initial }; }
export function useMemo(create, deps) {
  const at = index++;
  if (!same(slots[at]?.deps, deps)) slots[at] = { deps, value: create() };
  return slots[at].value;
}
export const useCallback = (callback, deps) => useMemo(() => callback, deps);
export function useEffect(effect, deps) {
  const at = index++;
  if (!slots[at] || !same(slots[at], deps)) { slots[at] = deps ?? []; effects.push(effect); }
}
export const useLayoutEffect = useEffect;
export function useSyncExternalStore(subscribe, read) {
  const at = index++;
  slots[at] ??= subscribe(() => { dirty = true; }) ?? true;
  return read();
}
export const useContext = (context) => context.value;
export const createContext = (value) => ({ value });
export const useDebugValue = () => {}, useId = () => `id-${index++}`, lazy = () => null, memo = (component) => component;
export class Component {}
export const jsx = (type, props) => ({ type, props }), jsxs = jsx, jsxDEV = jsx, Fragment = 'fragment', Suspense = 'suspense';
export const createElement = (type, props, ...children) => ({ type, props: { ...props, children } });
export default { useState, useRef, useMemo, useCallback, useEffect, useLayoutEffect, useSyncExternalStore, useContext, createContext, useDebugValue, createElement };
