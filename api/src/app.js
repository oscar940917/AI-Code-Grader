import express from 'express';

import CONFIG from './config.js';


const app = express();
app.use(express.json());

// import X from './routes/index.js';
// app.user('/api', X)

// HTTP Service start
app.listen(CONFIG.PORT, () => {
  console.log(`[HTTP]Service Started, http://localhost:${CONFIG.PORT}`);
});