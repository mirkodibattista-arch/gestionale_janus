export const demoOnline = import.meta.env?.VITE_AUTH_MODE === "demo-online";
const prefix = "janus.demo-online.v1.";
export const demoKey = (name: string) => prefix + name;
export const demoEnrollmentKey = demoKey("enrollment");
export const demoRoleKey = demoKey("role");

export function isSyntheticEmail(value: string) {
  return /@(?:[a-z0-9-]+\.)+(?:test|invalid|example)$/i.test(value);
}

export function isSyntheticPhone(value: string) {
  return /^(?:\+39)?(?:0+|0{6}\d{4})$/.test(value.replace(/[ ()-]/g, ""));
}

export async function resetDemoOnline() {
  const clear = () => {
    for (const storage of [localStorage, sessionStorage]) {
      for (let index = storage.length - 1; index >= 0; index--) {
        const key = storage.key(index);
        if (key?.startsWith(prefix)) storage.removeItem(key);
      }
    }
  };
  if (navigator.locks) await navigator.locks.request(demoEnrollmentKey, clear);
  else clear();
}
