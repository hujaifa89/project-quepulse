import handler from '../dist-server/vercel-handler.mjs';

export const config = {
  api: {
    bodyParser: false,
  },
};

export default handler;
