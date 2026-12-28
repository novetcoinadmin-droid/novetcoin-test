// 四面図の写し取りを裏側で動かす
import { trace, TraceError } from './trace.js';

onmessage = ({ data: { mesh, crisp, rich, pics } }) => {
  try { const r = trace(mesh, crisp, rich, pics, (rate) => postMessage({ rate })); postMessage({ done: r }, [r.image.buffer, r.rich.buffer]); } catch (e) { if (!(e instanceof TraceError)) console.error(e); postMessage({ error: e instanceof TraceError ? e.message : '写し取りの途中で止まりました。別の絵で試すか、パソコンで試してください。' }); }
};
