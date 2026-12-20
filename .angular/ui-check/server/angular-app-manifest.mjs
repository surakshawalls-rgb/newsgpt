
export default {
  bootstrap: () => import('./main.server.mjs').then(m => m.default),
  inlineCriticalCss: true,
  baseHref: "/",
  locale: undefined,
  routes: [
  {
    "renderMode": 2,
    "preload": [
      "chunk-QYED57HD.js",
      "chunk-5JWTBVNZ.js",
      "chunk-UGB5L4JA.js",
      "chunk-FF6TVHEE.js"
    ],
    "route": "/"
  },
  {
    "renderMode": 2,
    "preload": [
      "chunk-GXY647VU.js",
      "chunk-5JWTBVNZ.js",
      "chunk-UGB5L4JA.js",
      "chunk-FF6TVHEE.js"
    ],
    "route": "/reels"
  },
  {
    "renderMode": 2,
    "preload": [
      "chunk-J4DJC2CI.js",
      "chunk-LRIGU5DQ.js",
      "chunk-FF6TVHEE.js"
    ],
    "route": "/search"
  },
  {
    "renderMode": 2,
    "preload": [
      "chunk-GQ43TTTE.js",
      "chunk-UGB5L4JA.js"
    ],
    "route": "/saved"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-Z7NCL6RC.js",
      "chunk-LRIGU5DQ.js"
    ],
    "route": "/login"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-M5ZCVC2R.js"
    ],
    "route": "/admin"
  },
  {
    "renderMode": 1,
    "redirectTo": "/admin/login",
    "route": "/admin/login"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-M5ZCVC2R.js"
    ],
    "route": "/admin/notifications"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-M5ZCVC2R.js"
    ],
    "route": "/admin/news"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-M5ZCVC2R.js"
    ],
    "route": "/admin/providers"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-M5ZCVC2R.js"
    ],
    "redirectTo": "/admin",
    "route": "/admin/**"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-DMWBZ4W7.js"
    ],
    "route": "/reporter"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-DMWBZ4W7.js"
    ],
    "route": "/reporter/publish"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-DMWBZ4W7.js"
    ],
    "route": "/reporter/publish/*"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-DMWBZ4W7.js"
    ],
    "route": "/reporter/stories"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-DMWBZ4W7.js"
    ],
    "route": "/reporter/alerts"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-DMWBZ4W7.js"
    ],
    "route": "/reporter/profile"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-DMWBZ4W7.js"
    ],
    "route": "/reporter/guidelines"
  },
  {
    "renderMode": 1,
    "preload": [
      "chunk-DMWBZ4W7.js"
    ],
    "redirectTo": "/reporter",
    "route": "/reporter/**"
  },
  {
    "renderMode": 2,
    "redirectTo": "/",
    "route": "/**"
  }
],
  entryPointToBrowserMapping: undefined,
  assets: {
    "index.csr.html": {size: 7973, hash: "f09a1388714d5903e3c2ec3812c23454022d9af9ca3b4951dc8436d61755bc18", text: () => import("./assets-chunks/index_csr_html.mjs").then(m => m.default)},
    "index.server.html": {size: 1455, hash: "ae3cfd8d031b2bcee4cdd67e5ae664dead18f9f5ff3e3adfc2843e54269e9ea1", text: () => import("./assets-chunks/index_server_html.mjs").then(m => m.default)},
    "saved/index.html": {size: 16487, hash: "a2c8dd6eccf48d5abd7cc90dd0ab38ab8f00f7b6299ee32f8920b22787f5c0f5", text: () => import("./assets-chunks/saved_index_html.mjs").then(m => m.default)},
    "index.html": {size: 16591, hash: "636b6c32749f55092bc77668503ee0eb21d645e3fd40aa02c98c03854989e7e8", text: () => import("./assets-chunks/index_html.mjs").then(m => m.default)},
    "search/index.html": {size: 16539, hash: "c68e3eb658a0da79b672c50b5e4259d45a486f5fa86cae3015b385ce874c2a01", text: () => import("./assets-chunks/search_index_html.mjs").then(m => m.default)},
    "reels/index.html": {size: 16591, hash: "166abe5f8120ef6b086bceeaf3c4ee1d1f268f9eca0a693c90c22dacf31db2d7", text: () => import("./assets-chunks/reels_index_html.mjs").then(m => m.default)},
    "styles-32GN2ZDB.css": {size: 9329, hash: "e846HTlFNGo", text: () => import("./assets-chunks/styles-32GN2ZDB_css.mjs").then(m => m.default)}
  },
};
