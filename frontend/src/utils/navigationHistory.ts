/**
 * Safe In-App Navigation Stack & Android Hardware Back Interceptor
 * Prevents blind `navigate(-1)` hops to auth pages, wrong modules, or skipping in-module sub-views.
 */

const AUTH_OR_TRANSIENT_PREFIXES = [
  '/login',
  '/select-organization',
  '/register-organization',
  '/accept-invitation',
  '/reset-password',
];

const MAX_HISTORY_ENTRIES = 40;
const routeStack: string[] = [];
const backInterceptors: Array<() => boolean> = [];

export function isAuthOrTransientRoute(fullPath: string): boolean {
  const pathOnly = (fullPath || '').split('?')[0].trim() || '/';
  if (pathOnly === '/') return true;
  return AUTH_OR_TRANSIENT_PREFIXES.some(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`)
  );
}

export function recordNavigationRoute(pathname: string, search: string = ''): void {
  const fullPath = `${pathname || '/'}${search || ''}`;
  if (isAuthOrTransientRoute(fullPath)) return;

  const top = routeStack[routeStack.length - 1];
  if (top === fullPath) return;

  // Replace previous query sub-state on the same pathname so switching chats/docs/tabs never stacks loops
  const topPathOnly = top ? top.split('?')[0] : '';
  if (top && topPathOnly === (pathname || '/')) {
    routeStack[routeStack.length - 1] = fullPath;
    return;
  }

  // Keep stack clean when browser/router Back pops to the immediate previous entry
  if (routeStack.length >= 2 && routeStack[routeStack.length - 2] === fullPath) {
    routeStack.pop();
    return;
  }

  routeStack.push(fullPath);
  if (routeStack.length > MAX_HISTORY_ENTRIES) {
    routeStack.shift();
  }
}

export function resetNavigationHistory(): void {
  routeStack.length = 0;
}

export function getPreviousInAppRoute(currentFullPath: string): string | null {
  const currentPathOnly = (currentFullPath || '').split('?')[0];
  for (let i = routeStack.length - 1; i >= 0; i -= 1) {
    const candidate = routeStack[i];
    const candidatePathOnly = (candidate || '').split('?')[0];
    if (
      candidate &&
      candidate !== currentFullPath &&
      candidatePathOnly !== currentPathOnly &&
      !isAuthOrTransientRoute(candidate)
    ) {
      return candidate;
    }
  }
  return null;
}

export function popPreviousInAppRoute(currentFullPath: string, fallbackPath: string): string {
  const currentPathOnly = (currentFullPath || '').split('?')[0];
  // Remove trailing entries equal to current page/pathname or transient auth paths
  while (
    routeStack.length > 0 &&
    (routeStack[routeStack.length - 1] === currentFullPath ||
      routeStack[routeStack.length - 1].split('?')[0] === currentPathOnly ||
      isAuthOrTransientRoute(routeStack[routeStack.length - 1]))
  ) {
    routeStack.pop();
  }

  const prev = routeStack.pop();
  if (prev && prev !== currentFullPath && !isAuthOrTransientRoute(prev)) {
    return prev;
  }

  return fallbackPath;
}

export function registerBackInterceptor(handler: () => boolean): () => void {
  backInterceptors.push(handler);
  return () => {
    const idx = backInterceptors.lastIndexOf(handler);
    if (idx !== -1) {
      backInterceptors.splice(idx, 1);
    }
  };
}

export function runBackInterceptors(): boolean {
  for (let i = backInterceptors.length - 1; i >= 0; i -= 1) {
    try {
      if (backInterceptors[i]() === true) {
        return true;
      }
    } catch {
      // Ignore failing handler and continue
    }
  }
  return false;
}

export function navigateBackSafely(
  navigate: (to: string, options?: { replace?: boolean }) => void,
  currentFullPath: string,
  fallbackPath: string
): void {
  if (runBackInterceptors()) {
    return;
  }

  const target = popPreviousInAppRoute(currentFullPath, fallbackPath);
  if (target === currentFullPath) {
    if (fallbackPath && fallbackPath !== currentFullPath) {
      navigate(fallbackPath);
    }
    return;
  }

  navigate(target);
}
