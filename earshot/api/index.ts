// The whole API as one Vercel function. vercel.json routes /api/* here.
import { handle } from '../server/app.js';

export default {
  fetch(req: Request): Promise<Response> {
    return handle(req);
  },
};
