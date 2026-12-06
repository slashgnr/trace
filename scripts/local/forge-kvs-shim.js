// In-memory stand-in for @forge/kvs when running handlers locally.
const store = new Map();
export const kvs = {
  get: async (k) => store.get(k),
  set: async (k, v) => { store.set(k, v); },
  delete: async (k) => { store.delete(k); },
};
export default kvs;
