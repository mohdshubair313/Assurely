// Synthetic localhost acceptance entry only; never deploy this entry.
export {SessionQuota} from '../src/index.js';
export default {
  fetch(request, env) {
    return env.QUOTAS.get(env.QUOTAS.idFromName('synthetic-acceptance')).fetch(request);
  },
};
