declare module '*.sql' {
  const content: string;
  export default content;
}

/** nodejs_compat: AsyncLocalStorage (Anfrage-Kontext für Erweiterungs-Ereignisse) */
declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    getStore(): T | undefined;
    run<R>(store: T, fn: () => R): R;
  }
}
