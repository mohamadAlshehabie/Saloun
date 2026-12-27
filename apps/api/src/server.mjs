import { createApp } from './app.mjs';

const port = Number(process.env.PORT ?? 3000);
// 0.0.0.0 مطلوب على Render؛ محليًا يكفي أيضًا.
createApp().listen(port, '0.0.0.0', () => console.log(`saloun api listening on :${port}`));
