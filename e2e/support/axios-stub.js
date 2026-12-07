// Stand-in for src/axios.js in Node-only unit specs (used by ./node-src.js for '@/axios').
// Records every request and answers { data: { success: true, data: reply(call) } }.
const instance = {
  calls: [],
  reply: () => ({}),
  reset() { this.calls = []; this.reply = () => ({}); },
};
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  instance[method] = async (url, dataOrConfig) => {
    const hasBody = ['post', 'put', 'patch'].includes(method);
    const call = { method, url, data: hasBody ? dataOrConfig : undefined, params: hasBody ? undefined : dataOrConfig?.params };
    instance.calls.push(call);
    return { data: { success: true, data: instance.reply(call) } };
  };
}
module.exports = { instance, default: instance };
