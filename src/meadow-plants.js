import { atlas } from './grass.js';

// Злаки (ежа, мятлик, овсяница…) — один атлас, у каждого сорняка свой: вместе не влезли бы в одну текстуру.
export const [grassTufts, mugwortTufts, nettleTufts, tansyTufts, dandelionTufts, cloverTufts, yarrowTufts] = await Promise.all([
  atlas('grass-tufts'), atlas('mugwort-tufts'), atlas('nettle-tufts'), atlas('tansy-tufts'),
  atlas('dandelion-tufts', { turning: true }), atlas('clover-tufts', { turning: true }), atlas('yarrow-tufts', { turning: true }),
]);
