// src/index.ts
var name = "@vlln/dsh-plugin-better-sidebar-xueqiu";
var inject = ["timer", "shell", "webServer", "tools"];
function apply(ctx) {
  const g = ctx;
  const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
  const BASE = "https://stock.xueqiu.com";
  const SITE = "https://www.xueqiu.com";
  const WIN = typeof process !== "undefined" && process.platform === "win32";
  const CURL = WIN ? "curl.exe" : "curl";
  const NULL_DEV = WIN ? "NUL" : "/dev/null";
  const DEFAULT_WATCHLIST = ["SH600519", "SZ300750", "SZ002594", "SH601318", "00700", "AAPL"];
  const state = { cookie: "" };
  let watchlist = null;
  let uiState = null;
  let login = null;
  let cloudPid = null;
  const MIN_GAP_MS = 100;
  const MAX_CONCURRENCY = 2;
  let running = 0;
  let lastStart = 0;
  const waiters = [];
  function delay(ms) {
    return new Promise(function(r) {
      ctx.timeout(r, ms);
    });
  }
  function release() {
    running--;
    pump();
  }
  function pump() {
    while (running < MAX_CONCURRENCY && waiters.length) {
      const next = waiters.shift();
      running++;
      next();
    }
  }
  const GATE_TIMEOUT_MS = 3e4;
  function gate(fn) {
    return new Promise(function(resolve, reject) {
      waiters.push(async function() {
        let released = false;
        function rel() {
          if (released) return;
          released = true;
          running--;
          pump();
        }
        let settled = false;
        let watchdog = null;
        function settle(fnName, arg) {
          if (settled) return;
          settled = true;
          if (watchdog) {
            try {
              watchdog();
            } catch (e) {
            }
          }
          if (fnName === "resolve") resolve(arg);
          else reject(arg);
        }
        try {
          watchdog = ctx.timeout(function() {
            rel();
            settle("reject", new Error("[timeout] \u8BF7\u6C42\u8D85\u65F6(" + GATE_TIMEOUT_MS + "ms)\uFF0C\u5DF2\u91CA\u653E\u8C03\u5EA6\u69FD"));
          }, GATE_TIMEOUT_MS);
        } catch (e) {
        }
        try {
          const wait = lastStart + MIN_GAP_MS - Date.now();
          if (wait > 0) await delay(wait);
          lastStart = Date.now();
          settle("resolve", await fn());
        } catch (e) {
          settle("reject", e);
        } finally {
          rel();
        }
      });
      pump();
    });
  }
  const cache = /* @__PURE__ */ new Map();
  const inflight = /* @__PURE__ */ new Map();
  const CACHE_MAX_KEYS = 200;
  function cacheGet(key, ttl) {
    const e = cache.get(key);
    if (e && ttl > 0 && Date.now() - e.at < ttl) return e.value;
    return void 0;
  }
  function cachePut(key, value) {
    cache.set(key, { at: Date.now(), value });
    if (cache.size > CACHE_MAX_KEYS) {
      const now = Date.now();
      for (const k of Array.from(cache.keys())) {
        const e = cache.get(k);
        if (now - e.at > 864e5) cache.delete(k);
      }
    }
    while (cache.size > CACHE_MAX_KEYS) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
  }
  function enc(s) {
    try {
      return encodeURIComponent(String(s));
    } catch (e) {
      return String(s);
    }
  }
  function toQuery(params) {
    const parts = [];
    for (const k in params) {
      const v = params[k];
      if (v === void 0 || v === null || v === "") continue;
      parts.push(enc(k) + "=" + enc(v));
    }
    return parts.length ? "?" + parts.join("&") : "";
  }
  function getShell() {
    return g.shell;
  }
  let cookieSeeding = null;
  async function ensureCookie(force) {
    if (state.cookie && !force) return state.cookie;
    if (cookieSeeding) return cookieSeeding;
    const shell = getShell();
    if (!shell) return "";
    cookieSeeding = (async function() {
      const seedUrls = [
        "https://xueqiu.com/hq",
        "https://www.xueqiu.com/"
      ];
      let seen = {};
      let pairs = [];
      for (let i = 0; i < seedUrls.length; i++) {
        const cmd = CURL + " -s -L --max-time 12 -D - -o " + NULL_DEV + " '" + seedUrls[i] + "' -H 'User-Agent: " + UA + "'";
        const spec = shell.resolve({ command: cmd, timeoutMs: 15e3, stdoutMaxBytes: 65536 });
        let res = null;
        try {
          res = await shell.run(spec);
        } catch (e) {
          res = null;
        }
        if (!res || res.exitCode !== 0) continue;
        seen = {};
        pairs = [];
        const lines = String(res.stdout.text || "").split("\n");
        for (let j = 0; j < lines.length; j++) {
          const m = /^set-cookie:\s*([^=;\s]+)=([^;]*)/i.exec(lines[j].trim());
          if (m && !seen[m[1]]) {
            seen[m[1]] = true;
            pairs.push(m[1] + "=" + m[2]);
          }
        }
        if (seen.xq_a_token) break;
      }
      if (!seen.u) pairs.push("u=" + String(Date.now()) + String(Math.floor(Math.random() * 1e6)));
      state.cookie = pairs.join("; ");
      return state.cookie;
    })();
    const r = cookieSeeding;
    r.then(function() {
      cookieSeeding = null;
    }, function() {
      cookieSeeding = null;
    });
    return r;
  }
  async function curl(url, opts) {
    opts = opts || {};
    const shell = getShell();
    if (!shell) throw new Error("shell \u670D\u52A1\u4E0D\u53EF\u7528\uFF0C\u65E0\u6CD5\u8BBF\u95EE\u96EA\u7403");
    const cookie = opts.cookie !== void 0 ? opts.cookie : opts.anonymous || !login ? await ensureCookie(false) : login.cookie;
    let cmd = CURL + " -s --max-time 12 -X " + (opts.method || "GET") + " '" + url + "'";
    cmd += " -H 'User-Agent: " + UA + "'";
    cmd += " -H 'Referer: https://www.xueqiu.com/'";
    cmd += " -H 'Accept: application/json'";
    if (cookie) cmd += " -H 'Cookie: " + String(cookie).replace(/['"]/g, "") + "'";
    if (opts.body) {
      cmd += " -H 'Content-Type: application/x-www-form-urlencoded' --data '" + String(opts.body).replace(/'/g, "%27") + "'";
    }
    const spec = shell.resolve({ command: cmd, timeoutMs: 15e3, stdoutMaxBytes: 4194304 });
    const result = await shell.run(spec);
    if (result.exitCode !== 0) {
      throw new Error("curl \u5931\u8D25 (" + result.exitCode + ")");
    }
    return String(result.stdout.text || "");
  }
  function classifyError(data) {
    if (!data || !data.error_code || data.error_code === 0) return null;
    const code = String(data.error_code);
    const desc = String(data.error_description || "");
    if (code === "400016") return { kind: "cookie_expired", code, desc: desc || "Cookie \u5931\u6548", retryable: true };
    if (/频繁|频率|too many|429/i.test(desc) || code === "400017") return { kind: "rate_limited", code, desc: desc || "\u8BF7\u6C42\u8FC7\u4E8E\u9891\u7E41", retryable: true };
    return { kind: "api", code, desc: desc || "\u96EA\u7403\u9519\u8BEF " + code, retryable: false };
  }
  function looksLikeWafChallenge(text) {
    if (!text) return false;
    const head = String(text).slice(0, 2048);
    return head.indexOf("<") >= 0 && (head.indexOf("aliyun_waf") >= 0 || head.indexOf("_waf_") >= 0 || head.indexOf("acw_sc") >= 0);
  }
  async function getJSON(path, params, opts) {
    opts = opts || {};
    const url = (opts.base || BASE) + path + toQuery(params || {});
    const ttl = opts.ttl || 0;
    let anonymous = opts.anonymous === true;
    async function attempt(depth) {
      const err = await (async function() {
        let text;
        try {
          text = await curl(url, { cookie: opts.cookie, anonymous });
        } catch (e) {
          return { kind: "network", message: e.message, retryable: depth < 1 };
        }
        if (!text) return { kind: "empty", message: "\u96EA\u7403\u8FD4\u56DE\u7A7A\u54CD\u5E94\uFF08\u53EF\u80FD\u88AB\u98CE\u63A7\uFF09", retryable: true };
        let data;
        try {
          data = JSON.parse(text);
        } catch (e) {
          if (looksLikeWafChallenge(text)) return { kind: "waf", message: "WAF \u6311\u6218\uFF08curl \u6307\u7EB9\u88AB\u98CE\u63A7\u62E6\u622A\uFF09", retryable: false };
          return { kind: "parse", message: "\u54CD\u5E94\u89E3\u6790\u5931\u8D25: " + text.slice(0, 120), retryable: false };
        }
        const cls = classifyError(data);
        if (cls) return { kind: cls.kind, message: cls.desc, code: cls.code, retryable: cls.retryable };
        const d = data && data.data;
        if (path.indexOf("/chart/kline") !== -1 && d && typeof d === "object" && !Array.isArray(d.column) && String(d.items_size || "0") === "0") {
          return { kind: "empty_kline", message: "\u65E0K\u7EBF\u6570\u636E\uFF08\u68C0\u67E5\u4EE3\u7801\u662F\u5426\u6B63\u786E\uFF0C\u5982 SH600519\uFF1B\u5927\u9646\u7F51\u7EDC\u4E0B\u4E5F\u53EF\u80FD\u662F cookie \u79CD\u5B50\u4E0D\u5B8C\u6574\uFF09", retryable: true };
        }
        return { data };
      })();
      if (!err.kind) return err.data;
      if (!err.retryable || depth >= 2) throw new Error("[" + err.kind + "] " + err.message);
      if (err.kind === "cookie_expired" || err.kind === "empty" || err.kind === "empty_kline") {
        if (err.kind === "cookie_expired" && !anonymous && opts.cookie === void 0 && login) {
          anonymous = true;
        }
        await ensureCookie(true);
      } else if (err.kind === "rate_limited") {
        await delay(2e3 * (depth + 1));
      } else if (err.kind === "network") {
        await delay(500);
      }
      return attempt(depth + 1);
    }
    const hit = cacheGet(url, ttl);
    if (hit !== void 0) return Promise.resolve(hit);
    const pending = inflight.get(url);
    if (pending) return pending;
    const p = gate(function() {
      return attempt(0);
    }).then(function(data) {
      if (ttl > 0) cachePut(url, data);
      return data;
    });
    p.then(function() {
      inflight.delete(url);
    }, function() {
      inflight.delete(url);
    });
    inflight.set(url, p);
    return p;
  }
  function nz(v) {
    return v === void 0 ? null : v;
  }
  function sanitize(v) {
    if (v === void 0) return null;
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) {
      const out2 = [];
      for (let i = 0; i < v.length; i++) out2.push(sanitize(v[i]));
      return out2;
    }
    const out = {};
    for (const k in v) {
      if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = sanitize(v[k]);
    }
    return out;
  }
  function pickQuote(q) {
    if (!q) return null;
    return {
      symbol: nz(q.symbol),
      name: nz(q.name),
      code: nz(q.code),
      exchange: nz(q.exchange),
      type: nz(q.type),
      current: nz(q.current),
      percent: nz(q.percent),
      chg: nz(q.chg),
      open: nz(q.open),
      last_close: nz(q.last_close),
      high: nz(q.high),
      low: nz(q.low),
      volume: nz(q.volume),
      amount: nz(q.amount),
      turnover_rate: nz(q.turnover_rate),
      market_capital: nz(q.market_capital),
      float_market_capital: nz(q.float_market_capital),
      volume_ratio: nz(q.volume_ratio),
      amplitude: nz(q.amplitude),
      current_year_percent: nz(q.current_year_percent),
      pe_ttm: nz(q.pe_ttm),
      pe_lyr: nz(q.pe_lyr),
      pe_forecast: nz(q.pe_forecast),
      pb: nz(q.pb),
      eps: nz(q.eps),
      dividend_yield: nz(q.dividend_yield),
      high52w: nz(q.high52w),
      low52w: nz(q.low52w),
      limit_up: nz(q.limit_up),
      limit_down: nz(q.limit_down),
      status: nz(q.status)
    };
  }
  function mapKline(data) {
    const d = data && data.data ? data.data : null;
    if (!d || !d.column || !d.item) return { period: null, rows: [] };
    const idx = {};
    for (let i = 0; i < d.column.length; i++) idx[d.column[i]] = i;
    const rows = d.item.map(function(it) {
      return {
        timestamp: it[idx.timestamp],
        open: it[idx.open],
        high: it[idx.high],
        low: it[idx.low],
        close: it[idx.close],
        volume: it[idx.volume],
        amount: it[idx.amount],
        percent: it[idx.percent],
        chg: it[idx.chg],
        turnoverrate: it[idx.turnoverrate],
        pe: it[idx.pe],
        pb: it[idx.pb],
        market_capital: it[idx.market_capital]
      };
    });
    return { period: null, rows };
  }
  function mapPosts(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function(p) {
      let text = p.description || p.text || "";
      text = String(text).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 200);
      return {
        id: p.id,
        title: p.title || "",
        text,
        created_at: p.created_at,
        reply_count: p.reply_count,
        fav_count: p.fav_count,
        view_count: p.view_count,
        target: p.target,
        user: p.user ? { id: p.user.id, screen_name: p.user.screen_name, followers_count: p.user.followers_count } : null
      };
    });
  }
  function mapKOL(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map(function(u) {
      return {
        id: u.id,
        screen_name: u.screen_name,
        description: u.description || "",
        followers_count: u.followers_count,
        status_count: u.status_count,
        verified: u.verified,
        verified_description: u.verified_description,
        profile: u.profile,
        profile_image_url: u.profile_image_url
      };
    });
  }
  function stripHtml(s, max) {
    return String(s || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  }
  function mapTimeline(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function(p) {
      const rt = p.retweeted_status || null;
      return {
        id: p.id,
        title: String(p.title || ""),
        text: stripHtml(p.description || p.text, 300),
        created_at: nz(p.created_at),
        reply_count: nz(p.reply_count),
        retweet_count: nz(p.retweet_count),
        fav_count: nz(p.fav_count),
        view_count: nz(p.view_count),
        target: p.target || null,
        // 关联股票代码（如 SH600519），纯文字帖为空
        source: p.source || "",
        // 「来自雪球」等客户端标识
        user: p.user ? { id: p.user.id, screen_name: p.user.screen_name, verified: !!p.user.verified } : null,
        retweeted: rt ? {
          user: rt.user ? rt.user.screen_name : "",
          text: stripHtml(rt.description || rt.text, 160)
        } : null
      };
    });
  }
  function mapComments(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function(c) {
      return {
        id: c.id,
        text: stripHtml(c.text || c.description, 240),
        created_at: nz(c.created_at),
        like_count: nz(c.like_count),
        reply_count: nz(c.reply_count),
        user: c.user ? { id: c.user.id, screen_name: c.user.screen_name, verified: !!c.user.verified } : null,
        reply_screenName: c.reply_screenName || null
        // 楼中楼回复目标昵称（顶级评论为空）
      };
    });
  }
  function mapFinance(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function(r) {
      function v(key) {
        return r[key] && r[key][0] !== void 0 ? r[key][0] : null;
      }
      return {
        report_name: r.report_name,
        report_date: r.report_date,
        avg_roe: v("avg_roe"),
        basic_eps: v("basic_eps"),
        gross_selling_rate: v("gross_selling_rate"),
        net_selling_rate: v("net_selling_rate"),
        operating_income_yoy: v("operating_income_yoy"),
        net_profit_atsopc_yoy: v("net_profit_atsopc_yoy"),
        asset_liab_ratio: v("asset_liab_ratio"),
        current_ratio: v("current_ratio"),
        total_revenue: v("total_revenue"),
        net_profit_atsopc: v("net_profit_atsopc"),
        np_per_share: v("np_per_share"),
        operate_cash_flow_ps: v("operate_cash_flow_ps")
      };
    });
  }
  async function actQuote(args) {
    const symbols = Array.isArray(args.symbols) ? args.symbols : [String(args.symbols || "")];
    const list = symbols.filter(function(s) {
      return /^[A-Za-z0-9_.]+$/.test(s);
    });
    if (!list.length) return { list: [], status: null };
    const ttl = ttlFollow(await settingsIntervalMs("marketIntervalSec"), 2e3, 1e4);
    const data = await getJSON("/v5/stock/batch/quote.json", { symbol: list.join(",") }, { ttl });
    const items = data && data.data && data.data.items || [];
    const first = items[0];
    const status = first && first.market ? first.market.status_id : null;
    return {
      status: nz(status),
      list: items.map(function(it) {
        return pickQuote(it.quote);
      }).filter(Boolean)
    };
  }
  async function actQuoteDetail(args) {
    const symbol = String(args.symbol || "");
    const data = await getJSON("/v5/stock/quote.json", { symbol, extend: "detail" }, { ttl: 15e3 });
    return { quote: pickQuote(data.data && data.data.quote), market: data.data && data.data.market };
  }
  async function actKline(args) {
    const period = String(args.period || "day");
    const count = Math.min(Math.max(parseInt(args.count, 10) || 120, 5), 500);
    const symbol = String(args.symbol || "");
    let begin = Math.floor(Date.now() / 6e4) * 6e4;
    if (isFinite(Number(args.begin)) && Number(args.begin) > 0) begin = Math.floor(Number(args.begin) / 6e4) * 6e4;
    const data = await getJSON("/v5/stock/chart/kline.json", {
      symbol,
      period,
      type: "before",
      begin,
      count: -count,
      indicator: "kline,pe,pb,ps,pcf,market_capital"
    }, { ttl: period === "day" ? 3e5 : 3e4 });
    return mapKline(data);
  }
  async function actMinute(args) {
    const symbol = String(args.symbol || "");
    const data = await getJSON("/v5/stock/chart/minute.json", { symbol, period: "1d" }, { ttl: 1e4 });
    const d = data && data.data ? data.data : null;
    if (!d || !d.items) return { last_close: null, items: [] };
    return {
      last_close: d.last_close,
      items: d.items.map(function(it) {
        return { timestamp: it.timestamp, current: it.current, avg_price: it.avg_price, percent: it.percent, volume: it.volume, high: it.high, low: it.low };
      })
    };
  }
  async function actHot(args) {
    const market = String(args.market || "cn");
    const typeMap = { global: 10, us: 11, cn: 12, hk: 13 };
    const size = Math.min(Math.max(parseInt(args.size, 10) || 10, 1), 30);
    const ttl = ttlFollow(await settingsIntervalMs("contentIntervalSec"), 3e4, 3e5);
    const data = await getJSON("/v5/stock/hot_stock/list.json", { type: typeMap[market] || 12, size }, { ttl });
    const items = data && data.data && data.data.items || [];
    return {
      list: items.map(function(it) {
        return { symbol: it.symbol, code: it.code, name: it.name, current: it.current, percent: it.percent, chg: it.chg, exchange: it.exchange, value: it.value, rank_change: it.rank_change, increment: it.increment };
      })
    };
  }
  async function actSearch(args) {
    const q = String(args.q || "");
    if (!q) return { list: [] };
    const data = await getJSON("/query/v1/suggest_stock.json", { q, count: Math.min(parseInt(args.count, 10) || 8, 20) }, { base: SITE, ttl: 6e4 });
    const list = data && data.data || [];
    return {
      list: list.map(function(it) {
        return { code: it.code, name: it.query || it.name, type: it.type, stock_type: it.stock_type, label: it.label };
      })
    };
  }
  async function actSearchPosts(args) {
    const q = String(args.q || "");
    if (!q) return { list: [] };
    const data = await getJSON("/query/v1/search/status.json", { q, count: Math.min(parseInt(args.count, 10) || 10, 30) }, { base: SITE, ttl: 12e4 });
    return { list: mapPosts(data && data.list) };
  }
  async function actTimeline(args) {
    const lg = await loadLogin();
    if (!lg) throw new Error("\u672A\u767B\u5F55\uFF1A\u5173\u6CE8\u65F6\u95F4\u7EBF\u9700\u8981\u767B\u5F55\u540E\u67E5\u770B\uFF08\u9762\u677F\u53F3\u4E0A\u89D2 \u{1F464} \u767B\u5F55\uFF09");
    const maxId = parseInt(args.max_id, 10);
    const params = { source: "user" };
    if (isFinite(maxId) && maxId > 0) params.max_id = maxId;
    const ttl = ttlFollow(await settingsIntervalMs("contentIntervalSec"), 3e4, 12e4);
    const data = await getJSONSmart("/v4/statuses/home_timeline.json", params, { base: SITE, ttl });
    const items = data && data.home_timeline || [];
    return { list: mapTimeline(items), next_max_id: data ? nz(data.next_max_id) : -1 };
  }
  async function actComments(args) {
    const lg = await loadLogin();
    if (!lg) throw new Error("\u672A\u767B\u5F55\uFF1A\u67E5\u770B\u7559\u8A00\u9700\u8981\u767B\u5F55\u96EA\u7403\u8D26\u53F7");
    const id = parseInt(args.id, 10);
    if (!isFinite(id) || id <= 0) return { comments: [], next_max_id: -1, total: null };
    const maxId = parseInt(args.max_id, 10);
    const cursor = isFinite(maxId) && maxId > 0 ? maxId : -1;
    const size = Math.min(Math.max(parseInt(args.size, 10) || 20, 1), 50);
    const data = await getJSONSmart("/statuses/v3/comments.json", { id, type: 4, size, max_id: cursor }, { base: SITE, ttl: 6e4 });
    return {
      comments: mapComments(data && data.comments),
      next_max_id: data ? nz(data.next_max_id) : -1,
      total: data ? nz(data.status_reply_count) : null
    };
  }
  async function actNews(args) {
    const count = Math.min(Math.max(parseInt(args.count, 10) || 20, 1), 50);
    const maxId = parseInt(args.max_id, 10);
    const cursor = isFinite(maxId) && maxId > 0 ? maxId : -1;
    const ttl = ttlFollow(await settingsIntervalMs("contentIntervalSec"), 15e3, 12e4);
    const data = await getJSON("/statuses/livenews/list.json", { since_id: -1, max_id: cursor, count }, { base: SITE, ttl });
    const items = data && data.items || [];
    return {
      items: items.map(function(it) {
        return { id: it.id, text: it.text, mark: it.mark, created_at: it.created_at, target: it.target, view_count: it.view_count, reply_count: it.reply_count };
      })
    };
  }
  async function actKOL(args) {
    const symbol = String(args.symbol || "");
    const count = Math.min(Math.max(parseInt(args.count, 10) || 8, 1), 20);
    const data = await getJSON("/recommend/user/stock_hot_user.json", { symbol, start: 0, count }, { base: SITE, ttl: 36e5 });
    return { list: mapKOL(data) };
  }
  async function actUser(args) {
    const userId = String(args.userId || args.id || "");
    if (!userId) return { user: null, posts: [] };
    const data = await getJSON("/statuses/user_timeline.json", { user_id: userId, page: 1, count: Math.min(parseInt(args.count, 10) || 10, 30) }, { base: SITE, ttl: 3e5 });
    const statuses = data && data.statuses || [];
    const first = statuses[0];
    return {
      user: first && first.user ? {
        id: first.user.id,
        screen_name: first.user.screen_name,
        followers_count: first.user.followers_count,
        status_count: first.user.status_count,
        verified: first.user.verified,
        description: first.user.description,
        profile: first.user.profile
      } : null,
      posts: mapPosts(statuses)
    };
  }
  async function actFinance(args) {
    const symbol = String(args.symbol || "");
    const data = await getJSON("/v5/stock/finance/cn/indicator.json", { symbol, type: "all", is_detail: "true", count: 4 }, { ttl: 864e5 });
    const d = data && data.data ? data.data : null;
    return {
      quote_name: d ? d.quote_name : null,
      last_report_name: d ? d.last_report_name : null,
      list: mapFinance(d ? d.list : null)
    };
  }
  const XQ_FETCH_WORKER = [
    'const http=require("http"),crypto=require("crypto");',
    'const PORT=process.env.XQ_PORT||"9222";',
    'const REL=process.env.XQ_REL||"/";',
    "function done(o){process.stdout.write(JSON.stringify(o)+String.fromCharCode(10),function(){process.exit(0)})}",
    'const key=crypto.randomBytes(16).toString("base64");',
    'const req=http.request({host:"127.0.0.1",port:PORT,path:"/devtools/browser",headers:{Connection:"Upgrade",Upgrade:"websocket","Sec-WebSocket-Key":key,"Sec-WebSocket-Version":13}});',
    'req.on("error",function(e){done({error:"connect:"+e.message})});req.end();',
    'const t=setTimeout(function(){done({error:"timeout:30s"})},30000);',
    'req.on("upgrade",function(res,socket,head){',
    "  let buf=head&&head.length?Buffer.from(head):Buffer.alloc(0);let mid=0;const pend={};",
    "  function send(op,s){const p=Buffer.from(s);const m=crypto.randomBytes(4);let h;",
    "    if(p.length<126){h=Buffer.alloc(2);h[1]=128|p.length}",
    "    else if(p.length<65536){h=Buffer.alloc(4);h[1]=128|126;h.writeUInt16BE(p.length,2)}",
    "    else{h=Buffer.alloc(10);h[1]=128|127;h.writeUInt32BE(0,2);h.writeUInt32BE(p.length,6)}",
    "    h[0]=128|op;const fr=Buffer.alloc(p.length);for(let i=0;i<p.length;i++)fr[i]=p[i]^m[i%4];",
    "    socket.write(Buffer.concat([h,m,fr]))}",
    "  function call(method,params,cb,sid){mid++;pend[mid]=cb||null;const msg={id:mid,method:method,params:params||{}};if(sid)msg.sessionId=sid;send(1,JSON.stringify(msg))}",
    "  function onMsg(s){let m;try{m=JSON.parse(s)}catch(e){return}",
    "    if(m.id&&pend[m.id]){const cb=pend[m.id];delete pend[m.id];cb(m.result||{},m.error||null)}",
    "  }",
    "  function parse(){",
    "    while(buf.length>=2){",
    "      const op=buf[0]&15;const msk=(buf[1]&128)!==0;let len=buf[1]&127;let off=2;",
    "      if(len===126){if(buf.length<4)return;len=buf.readUInt16BE(2);off=4}",
    "      else if(len===127){if(buf.length<10)return;len=Number(buf.readBigUInt64BE(2));off=10}",
    "      if(msk)off+=4;",
    "      if(buf.length<off+len)return;",
    "      const pl=buf.slice(off,off+len);buf=buf.slice(off+len);",
    '      if(op===1||op===2)onMsg(pl.toString("utf8"));',
    "      else if(op===8)process.exit(0);",
    '      else if(op===9)send(10,"")}}',
    '  socket.on("data",function(c){buf=Buffer.concat([buf,c]);parse()});',
    '  socket.on("error",function(){done({error:"socket"})});',
    '  function isXq(u){return u.indexOf("https://xueqiu.com")===0||u.indexOf("https://www.xueqiu.com")===0}',
    '  function findXq(list){for(let i=0;i<list.length;i++){const ti=list[i];if(ti.type==="page"&&isXq(String(ti.url||"")))return ti}return null}',
    "  function evaluateIn(tid){",
    '    call("Target.attachToTarget",{targetId:tid,flatten:true},function(r1,e1){',
    '      if(e1||!r1||!r1.sessionId){clearTimeout(t);done({error:"attach:"+JSON.stringify(e1||"nosession").slice(0,120)})}',
    "      const sid=r1.sessionId;const Q=String.fromCharCode(34);",
    '      const expr="fetch("+JSON.stringify(REL)+",{headers:{"+Q+"X-Requested-With"+Q+":"+Q+"XMLHttpRequest"+Q+"}}).then(function(r){return r.text()}).catch(function(e){return "+Q+"__FETCH_ERR__"+Q+"+String(e&&e.message||e)})";',
    '      call("Runtime.evaluate",{expression:expr,awaitPromise:true,returnByValue:true},function(r2,e2){',
    "        clearTimeout(t);",
    '        if(e2){done({error:"eval:"+JSON.stringify(e2).slice(0,120)})}',
    '        else if(r2&&r2.exceptionDetails){done({error:"page-exception:"+String((r2.exceptionDetails.exception&&r2.exceptionDetails.exception.description)||"").slice(0,120)})}',
    '        else if(r2&&r2.result&&typeof r2.result.value==="string"){done({body:r2.result.value})}',
    '        else{done({error:"no-value:"+JSON.stringify(r2&&r2.result).slice(0,120)})}',
    "      },sid);",
    "    });",
    "  }",
    "  function getTargets(afterCreate){",
    '    call("Target.getTargets",{},function(r){',
    "      const xq=findXq((r&&r.targetInfos)||[]);",
    "      if(xq)evaluateIn(xq.targetId);",
    '      else if(!afterCreate)call("Target.createTarget",{url:"https://xueqiu.com/"},function(){',
    "        setTimeout(function(){getTargets(true)},3500);",
    "      });",
    '      else{clearTimeout(t);done({error:"no-xueqiu-tab"})}',
    "    });",
    "  }",
    "  getTargets(false);",
    "});"
  ].join("\n");
  let stdlibPromise = null;
  function nodeStdlib() {
    if (!stdlibPromise) {
      stdlibPromise = (async function() {
        try {
          const http = await import("http");
          const crypto = await import("crypto");
          if (!http || typeof http.request !== "function" || !crypto || typeof crypto.randomBytes !== "function") throw new Error("incomplete");
          return { http, crypto };
        } catch (e) {
          throw new Error("[nostdlib] node:http/crypto \u4E0D\u53EF\u7528: " + String(e && e.message || e));
        }
      })();
      stdlibPromise.catch(function() {
        stdlibPromise = null;
      });
    }
    return stdlibPromise;
  }
  const cdpState = { socket: null, connecting: null, mods: null, mid: 0, pending: /* @__PURE__ */ new Map(), sessions: /* @__PURE__ */ new Map(), keepAliveOn: false };
  function cdpPortOf() {
    try {
      if (typeof process !== "undefined" && process.env && process.env.XQ_CDP_PORT) return String(process.env.XQ_CDP_PORT);
    } catch (e) {
    }
    return "9222";
  }
  function cdpSendFrame(s, op, payload) {
    const p = Buffer.from(payload);
    const m = cdpState.mods.crypto.randomBytes(4);
    let h;
    if (p.length < 126) {
      h = Buffer.alloc(2);
      h[1] = 128 | p.length;
    } else if (p.length < 65536) {
      h = Buffer.alloc(4);
      h[1] = 128 | 126;
      h.writeUInt16BE(p.length, 2);
    } else {
      h = Buffer.alloc(10);
      h[1] = 128 | 127;
      h.writeUInt32BE(0, 2);
      h.writeUInt32BE(p.length, 6);
    }
    h[0] = 128 | op;
    const fr = Buffer.alloc(p.length);
    for (let i = 0; i < p.length; i++) fr[i] = p[i] ^ m[i % 4];
    s.write(Buffer.concat([h, m, fr]));
  }
  function cdpOnDead() {
    const s = cdpState.socket;
    cdpState.socket = null;
    cdpState.sessions.clear();
    if (s) {
      try {
        s.destroy();
      } catch (e) {
      }
    }
    for (const entry of Array.from(cdpState.pending.values())) {
      try {
        entry.reject(new Error("CDP \u8FDE\u63A5\u4E2D\u65AD"));
      } catch (e) {
      }
    }
    cdpState.pending.clear();
  }
  function cdpDispatch(text) {
    let m;
    try {
      m = JSON.parse(text);
    } catch (e) {
      return;
    }
    if (m && m.id !== void 0 && cdpState.pending.has(m.id)) {
      const p = cdpState.pending.get(m.id);
      cdpState.pending.delete(m.id);
      if (m.error) p.reject(new Error("CDP " + String(m.error && m.error.message || "error").slice(0, 100)));
      else p.resolve(m.result || {});
    }
  }
  function cdpCall(method, params, sid, timeoutMs) {
    return new Promise(function(resolve, reject) {
      const sock = cdpState.socket;
      if (!sock) {
        reject(new Error("CDP \u672A\u8FDE\u63A5"));
        return;
      }
      const id = ++cdpState.mid;
      const msg = { id, method, params: params || {} };
      if (sid) msg.sessionId = sid;
      let done = false;
      const timer = ctx.timeout(function() {
        if (done) return;
        done = true;
        cdpState.pending.delete(id);
        reject(new Error("CDP " + method + " \u8D85\u65F6"));
      }, timeoutMs || 15e3);
      cdpState.pending.set(id, {
        resolve: function(r) {
          if (done) return;
          done = true;
          try {
            timer();
          } catch (e) {
          }
          resolve(r || {});
        },
        reject: function(e) {
          if (done) return;
          done = true;
          try {
            timer();
          } catch (e2) {
          }
          reject(e);
        }
      });
      try {
        cdpSendFrame(sock, 1, JSON.stringify(msg));
      } catch (e) {
        if (!done) {
          done = true;
          cdpState.pending.delete(id);
          try {
            timer();
          } catch (e2) {
          }
          reject(e);
        }
      }
    });
  }
  function cdpConnect() {
    if (cdpState.socket) return Promise.resolve(cdpState.socket);
    if (cdpState.connecting) return cdpState.connecting;
    const port = cdpPortOf();
    cdpState.connecting = nodeStdlib().then(function(mods) {
      return new Promise(function(resolve, reject) {
        const key = mods.crypto.randomBytes(16).toString("base64");
        const req = mods.http.request({
          host: "127.0.0.1",
          port,
          path: "/devtools/browser",
          headers: { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Key": key, "Sec-WebSocket-Version": 13 }
        });
        const timer = ctx.timeout(function() {
          try {
            req.destroy();
          } catch (e) {
          }
          reject(new Error("\u8FDE\u63A5 Chrome CDP " + port + " \u8D85\u65F6\u2014\u2014\u82E5\u5F39\u4E86\u300C\u5141\u8BB8\u8FDC\u7A0B\u8C03\u8BD5\u300D\u786E\u8BA4\u6846\uFF0C\u8BF7\u70B9\u5141\u8BB8"));
        }, 8e3);
        req.on("error", function(e) {
          try {
            timer();
          } catch (e2) {
          }
          reject(new Error("\u8FDE\u4E0D\u4E0A\u672C\u673A Chrome CDP " + port + "\uFF1A" + e.message));
        });
        req.end();
        req.on("upgrade", function(res, socket, head) {
          try {
            timer();
          } catch (e) {
          }
          cdpState.socket = socket;
          cdpState.mods = mods;
          let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
          socket.on("data", function(c) {
            buf = Buffer.concat([buf, c]);
            while (buf.length >= 2) {
              const op = buf[0] & 15;
              const msk = (buf[1] & 128) !== 0;
              let len = buf[1] & 127;
              let off = 2;
              if (len === 126) {
                if (buf.length < 4) return;
                len = buf.readUInt16BE(2);
                off = 4;
              } else if (len === 127) {
                if (buf.length < 10) return;
                len = Number(buf.readBigUInt64BE(2));
                off = 10;
              }
              if (msk) off += 4;
              if (buf.length < off + len) return;
              const pl = buf.slice(off, off + len);
              buf = buf.slice(off + len);
              if (op === 1 || op === 2) cdpDispatch(pl.toString("utf8"));
              else if (op === 8) {
                cdpOnDead();
                return;
              } else if (op === 9) {
                try {
                  cdpSendFrame(socket, 10, "");
                } catch (e) {
                }
              }
            }
          });
          socket.on("error", function() {
            cdpOnDead();
          });
          socket.on("close", function() {
            cdpOnDead();
          });
          resolve(socket);
        });
      });
    });
    cdpState.connecting.then(function() {
      cdpState.connecting = null;
    }, function() {
      cdpState.connecting = null;
    });
    if (!cdpState.keepAliveOn) {
      cdpState.keepAliveOn = true;
      (function beat() {
        ctx.timeout(function() {
          if (cdpState.socket) cdpCall("Browser.getVersion", {}, null, 6e3).catch(function() {
            cdpOnDead();
          });
          beat();
        }, 3e4);
      })();
    }
    return cdpState.connecting;
  }
  function findXqTarget(list) {
    for (let i = 0; i < list.length; i++) {
      const ti = list[i];
      const u = String(ti && ti.url || "");
      if (ti && ti.type === "page" && (u.indexOf("https://xueqiu.com") === 0 || u.indexOf("https://www.xueqiu.com") === 0)) return ti;
    }
    return null;
  }
  async function cdpPageFetch(port, relUrl) {
    await cdpConnect();
    let r = await cdpCall("Target.getTargets", {});
    let xq = findXqTarget(r && r.targetInfos || []);
    if (!xq) {
      await cdpCall("Target.createTarget", { url: "https://xueqiu.com/", background: true }).catch(function() {
      });
      await delay(3500);
      r = await cdpCall("Target.getTargets", {});
      xq = findXqTarget(r && r.targetInfos || []);
    }
    if (!xq) throw new Error("\u6D4F\u89C8\u5668\u91CC\u6CA1\u6709\u96EA\u7403\u6807\u7B7E\u9875\uFF08\u540E\u53F0\u81EA\u52A8\u521B\u5EFA\u5931\u8D25\uFF09");
    const expr = "fetch(" + JSON.stringify(relUrl) + ',{headers:{"X-Requested-With":"XMLHttpRequest"}}).then(function(r){return r.text()}).catch(function(e){return "__FETCH_ERR__"+String(e&&e.message||e)})';
    async function evalIn(sid2) {
      return cdpCall("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }, sid2, 25e3);
    }
    let sid = cdpState.sessions.get(xq.targetId);
    let r3 = null;
    if (sid) {
      try {
        r3 = await evalIn(sid);
      } catch (e) {
        cdpState.sessions.delete(xq.targetId);
        sid = void 0;
      }
    }
    if (!sid) {
      const att = await cdpCall("Target.attachToTarget", { targetId: xq.targetId, flatten: true });
      sid = att && att.sessionId;
      if (!sid) throw new Error("attachToTarget \u672A\u8FD4\u56DE sessionId");
      cdpState.sessions.set(xq.targetId, sid);
      r3 = await evalIn(sid);
    }
    if (r3 && r3.exceptionDetails) throw new Error("\u9875\u9762\u6267\u884C\u5F02\u5E38: " + String(r3.exceptionDetails.exception && r3.exceptionDetails.exception.description || "").slice(0, 100));
    const v = r3 && r3.result && r3.result.value;
    if (typeof v !== "string") throw new Error("\u9875\u9762\u65E0\u8FD4\u56DE\u503C");
    return v;
  }
  async function browserFetchShell(port, relUrl) {
    const shell = getShell();
    if (!shell) throw new Error("[waf] shell \u670D\u52A1\u4E0D\u53EF\u7528\uFF0C\u65E0\u6CD5\u8D70\u6D4F\u89C8\u5668\u901A\u9053");
    const cmd = "XQ_PORT='" + port + "' XQ_REL='" + relUrl + "' node -e '" + XQ_FETCH_WORKER + "'";
    const r = await shell.run(shell.resolve({ command: cmd, timeoutMs: 35e3, stdoutMaxBytes: 4194304 }));
    if (r.exitCode !== 0) {
      throw new Error("[waf] \u6D4F\u89C8\u5668\u901A\u9053\u6267\u884C\u5931\u8D25\u2014\u2014\u9700\u672C\u673A\u65E5\u5E38 Chrome \u5F00\u542F CDP \u8C03\u8BD5\u7AEF\u53E3 " + port + " \u4E14\u5DF2\u767B\u5F55\u96EA\u7403");
    }
    let out = {};
    try {
      const lines = String(r.stdout.text || "").trim().split("\n").filter(Boolean);
      out = JSON.parse(lines[lines.length - 1] || "{}");
    } catch (e) {
      out = {};
    }
    if (!out || out.error) {
      throw new Error("[waf] \u6D4F\u89C8\u5668\u901A\u9053\u5931\u8D25: " + (out && out.error || "\u65E0\u8F93\u51FA") + "\uFF08\u9700\u672C\u673A\u5DF2\u767B\u5F55\u96EA\u7403\u7684 Chrome\uFF0CCDP \u7AEF\u53E3 " + port + "\uFF09");
    }
    return String(out.body || "");
  }
  async function browserFetchJSON(base, relUrl) {
    let port = "9222";
    try {
      if (typeof process !== "undefined" && process.env && process.env.XQ_CDP_PORT) port = String(process.env.XQ_CDP_PORT);
    } catch (e) {
    }
    let body = null;
    try {
      body = await cdpPageFetch(port, relUrl);
    } catch (e) {
      const msg = String(e && e.message || e);
      if (msg.indexOf("[nostdlib]") !== 0) throw new Error("[waf] " + msg);
      body = await browserFetchShell(port, relUrl);
    }
    if (body.indexOf("__FETCH_ERR__") === 0) throw new Error("[waf] \u9875\u9762\u8BF7\u6C42\u5931\u8D25: " + body.slice(14, 140));
    if (looksLikeWafChallenge(body)) throw new Error("[waf] \u6D4F\u89C8\u5668\u9875\u9762\u4E5F\u88AB\u98CE\u63A7\u6311\u6218\uFF08\u8BE5 Chrome \u53EF\u80FD\u672A\u767B\u5F55\u96EA\u7403\uFF09");
    let data;
    try {
      data = JSON.parse(body);
    } catch (e) {
      throw new Error("[waf] \u6D4F\u89C8\u5668\u901A\u9053\u8FD4\u56DE\u975E JSON: " + body.slice(0, 120));
    }
    const cls = classifyError(data);
    if (cls) throw new Error("[" + cls.kind + "] " + cls.desc);
    return data;
  }
  const wafBlocked = {};
  async function getJSONSmart(path, params, opts) {
    opts = opts || {};
    const url = (opts.base || BASE) + path + toQuery(params || {});
    const ttl = opts.ttl || 0;
    const hit = cacheGet(url, ttl);
    if (hit !== void 0) return hit;
    if (!wafBlocked[path]) {
      try {
        return await getJSON(path, params, opts);
      } catch (e) {
        const msg = String(e && e.message || e);
        if (msg.indexOf("[waf]") !== 0) throw e;
        wafBlocked[path] = true;
      }
    }
    const bkey = "browser:" + url;
    const pending = inflight.get(bkey);
    if (pending) return pending;
    const rel = path + toQuery(params || {});
    const p = browserFetchJSON(opts.base || BASE, rel).then(function(data) {
      if (ttl > 0) cachePut(url, data);
      return data;
    });
    p.then(function() {
      inflight.delete(bkey);
    }, function() {
      inflight.delete(bkey);
    });
    inflight.set(bkey, p);
    return p;
  }
  async function loadWatchlist() {
    if (watchlist) return watchlist;
    watchlist = { symbols: DEFAULT_WATCHLIST.slice() };
    const fs = g.get("fs");
    const sp = g.get("sandboxPolicy");
    const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null;
    if (fs && root) {
      try {
        const target = await fs.resolve(".xueqiu-watchlist.json", { cwd: root });
        const text = await fs.readText(target);
        const parsed = JSON.parse(text);
        if (parsed && Array.isArray(parsed.symbols) && parsed.symbols.length) {
          watchlist = { symbols: parsed.symbols.slice(0, 200), lastSyncAt: Number(parsed.lastSyncAt) || 0 };
        }
      } catch (e) {
      }
    }
    return watchlist;
  }
  async function saveWatchlist() {
    const fs = g.get("fs");
    const sp = g.get("sandboxPolicy");
    const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null;
    if (!fs || !root) return;
    try {
      const target = await fs.resolve(".xueqiu-watchlist.json", { cwd: root });
      await fs.writeText(target, JSON.stringify(watchlist));
    } catch (e) {
    }
  }
  async function actWatchlistGet() {
    const wl = await loadWatchlist();
    await maybeAutoSync();
    return { symbols: (watchlist || wl).symbols };
  }
  let syncInflight = false;
  const SYNC_INTERVAL_MS = 10 * 60 * 1e3;
  async function maybeAutoSync(force) {
    const lg = await loadLogin();
    if (!lg || syncInflight) return false;
    const wl = await loadWatchlist();
    const last = Number(wl.lastSyncAt) || 0;
    if (!force && Date.now() - last < SYNC_INTERVAL_MS) return false;
    syncInflight = true;
    try {
      const cloud = await fetchCloudWatchlist();
      if (!cloud.symbols.length) {
        wl.lastSyncAt = Date.now();
        watchlist = wl;
        await saveWatchlist();
        return false;
      }
      const cur = wl.symbols;
      const changed = cur.length !== cloud.symbols.length || cloud.symbols.some(function(s, i) {
        return cur[i] !== s;
      });
      if (changed) {
        watchlist = { symbols: cloud.symbols.slice(0, 200), lastSyncAt: Date.now() };
      } else {
        wl.lastSyncAt = Date.now();
        watchlist = wl;
      }
      await saveWatchlist();
      return changed;
    } catch (e) {
      return false;
    } finally {
      syncInflight = false;
    }
  }
  async function actWatchlistAdd(args) {
    const symbol = String(args.symbol || "");
    if (!/^[A-Za-z0-9_.]+$/.test(symbol)) throw new Error("\u65E0\u6548\u4EE3\u7801: " + symbol);
    const wl = await loadWatchlist();
    if (wl.symbols.indexOf(symbol) === -1) {
      wl.symbols.push(symbol);
      await saveWatchlist();
      cloudWatchAdd(symbol).catch(function() {
      });
    }
    return { symbols: wl.symbols };
  }
  async function actWatchlistRemove(args) {
    const symbol = String(args.symbol || "");
    const wl = await loadWatchlist();
    const i = wl.symbols.indexOf(symbol);
    if (i !== -1) {
      wl.symbols.splice(i, 1);
      await saveWatchlist();
      cloudWatchDelete(symbol).catch(function() {
      });
    }
    return { symbols: wl.symbols };
  }
  function b64urlDecode(s) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const map = {};
    for (let i = 0; i < chars.length; i++) map[chars[i]] = i;
    let bits = 0, acc = 0, out = "";
    for (let i = 0; i < s.length; i++) {
      const v = map[s[i]];
      if (v === void 0) continue;
      acc = acc << 6 | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out += String.fromCharCode(acc >> bits & 255);
      }
    }
    try {
      return decodeURIComponent(out.split("").map(function(c) {
        return "%" + ("0" + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(""));
    } catch (e) {
      return out;
    }
  }
  function decodeJwt(token) {
    try {
      const parts = String(token).split(".");
      if (parts.length < 2) return null;
      return JSON.parse(b64urlDecode(parts[1]));
    } catch (e) {
      return null;
    }
  }
  function cookieJar(cookie) {
    const jar = {};
    String(cookie || "").split(";").forEach(function(kv) {
      const i = kv.indexOf("=");
      if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
    });
    return jar;
  }
  function cleanCookieInput(raw) {
    let c = String(raw || "").trim();
    if (/^cookie\s*:/i.test(c)) c = c.replace(/^cookie\s*:\s*/i, "");
    return c.replace(/[\r\n]+/g, " ").trim();
  }
  async function loginFilePath() {
    const fs = g.get("fs");
    const sp = g.get("sandboxPolicy");
    const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null;
    if (!fs || !root) return null;
    try {
      return await fs.resolve(".xueqiu-login.json", { cwd: root });
    } catch (e) {
      return null;
    }
  }
  async function loadLogin() {
    if (login !== null) return login;
    const fs = g.get("fs");
    const target = await loginFilePath();
    if (fs && target) {
      try {
        const text = await fs.readText(target);
        const parsed = JSON.parse(text);
        if (parsed && parsed.cookie && /xq_a_token=/.test(parsed.cookie)) login = parsed;
      } catch (e) {
      }
    }
    return login;
  }
  async function saveLogin() {
    const fs = g.get("fs");
    const target = await loginFilePath();
    if (!fs || !target) return;
    try {
      await fs.writeText(target, JSON.stringify(login || {}));
    } catch (e) {
    }
  }
  function pickCloudPid(data) {
    const cats = data.stocks || [];
    for (let i = 0; i < cats.length; i++) {
      const c = cats[i];
      if (c && (c.name === "\u5168\u90E8" || c.id === -1) && (c.pid || c.id)) return c.pid || c.id;
    }
    if (cats.length && (cats[0].pid || cats[0].id)) return cats[0].pid || cats[0].id;
    const portfolios = data.portfolios || [];
    const def = portfolios[0] || null;
    return def ? def.pid || def.id || def.portfolio_id || null : null;
  }
  async function fetchCloudWatchlist() {
    const plist = await getJSON("/v5/stock/portfolio/list.json", { system: "true" }, {});
    const data = plist && plist.data || plist || {};
    const pid = pickCloudPid(data);
    if (!pid) return { pid: null, symbols: [] };
    cloudPid = pid;
    const s = await getJSON("/v5/stock/portfolio/stock/list.json", { size: 200, category: 1, pid }, {});
    const stocks = s && s.data && s.data.stocks || s && s.data || [];
    const symbols = [];
    for (let i = 0; i < stocks.length; i++) {
      const sym = stocks[i] && (stocks[i].stock_symbol || stocks[i].symbol);
      if (sym && symbols.indexOf(sym) === -1) symbols.push(sym);
    }
    return { pid, symbols };
  }
  async function ensureCloudPid() {
    if (cloudPid) return cloudPid;
    try {
      await fetchCloudWatchlist();
    } catch (e) {
    }
    return cloudPid;
  }
  async function cloudWatchAdd(symbol) {
    if (!login) return;
    await curl(BASE + "/v5/stock/portfolio/stock/add.json", { method: "POST", body: "symbols=" + enc(symbol) + "&category=1" });
  }
  async function cloudWatchDelete(symbol) {
    if (!login) return;
    await curl(BASE + "/v5/stock/portfolio/stock/cancel.json", { method: "POST", body: "symbols=" + enc(symbol) });
  }
  async function actLoginStatus() {
    const lg = await loadLogin();
    const path = await loginFilePath();
    if (!lg) return { loggedIn: false, path };
    let expired = false;
    const jar = cookieJar(lg.cookie);
    const jwt = jar.xq_id_token ? decodeJwt(jar.xq_id_token) : null;
    if (jwt && jwt.exp && Date.now() / 1e3 > jwt.exp) expired = true;
    let uid = lg.uid || null;
    let screenName = lg.screenName || "";
    if (jwt && !expired) {
      if (!uid) uid = jwt.uid || null;
      if (!screenName) screenName = String(jwt.cn || jwt.screen_name || jwt.name || "");
    }
    return { loggedIn: !expired, expired, screenName, uid, path, savedAt: lg.savedAt || null };
  }
  async function actLoginSave(args) {
    const cookie = cleanCookieInput(args.cookie);
    if (!cookie || cookie.indexOf("xq_a_token=") === -1) {
      throw new Error("Cookie \u4E2D\u7F3A\u5C11 xq_a_token\uFF0C\u8BF7\u786E\u8BA4\u590D\u5236\u7684\u662F\u5DF2\u767B\u5F55\u96EA\u7403\u7684\u5B8C\u6574 Cookie \u8BF7\u6C42\u5934");
    }
    const jar = cookieJar(cookie);
    let uid = null, screenName = "";
    const jwt = jar.xq_id_token ? decodeJwt(jar.xq_id_token) : null;
    if (jwt) {
      uid = jwt.uid || null;
      screenName = String(jwt.cn || jwt.screen_name || jwt.name || "");
      if (jwt.exp && Date.now() / 1e3 > jwt.exp) {
        throw new Error("Cookie \u5DF2\u8FC7\u671F\uFF08\u767B\u5F55\u4EE4\u724C\u6709\u6548\u671F\u5DF2\u8FC7\uFF09\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55\u96EA\u7403\u540E\u590D\u5236\u65B0 Cookie");
      }
    }
    if (!uid && jar.u) uid = jar.u;
    const url = BASE + "/v5/stock/portfolio/list.json" + toQuery({ system: "true" });
    let plist;
    try {
      const text = await curl(url, { cookie });
      plist = JSON.parse(text);
    } catch (e) {
      throw new Error("\u65E0\u6CD5\u8BBF\u95EE\u96EA\u7403\u6821\u9A8C Cookie: " + String(e && e.message || e));
    }
    const cls = classifyError(plist);
    if (cls) throw new Error("Cookie \u6821\u9A8C\u5931\u8D25 [" + cls.code + "]: " + cls.desc + "\uFF08\u8BF7\u786E\u8BA4\u6D4F\u89C8\u5668\u5904\u4E8E\u767B\u5F55\u72B6\u6001\u540E\u91CD\u65B0\u590D\u5236\uFF09");
    login = { cookie, uid, screenName, savedAt: Date.now() };
    cloudPid = null;
    await saveLogin();
    let symbols = null;
    try {
      await maybeAutoSync(true);
      symbols = (watchlist || {}).symbols;
    } catch (e) {
    }
    return { loggedIn: true, screenName, uid, symbols };
  }
  async function actLoginLogout() {
    login = null;
    cloudPid = null;
    await saveLogin();
    return { loggedIn: false };
  }
  const XQ_CDP_WORKER = [
    'const http=require("http"),crypto=require("crypto");',
    'let U=process.env.XQ_WS||"";',
    'if(U.indexOf("ws://")===0)U="http"+U.slice(2);else if(U.indexOf("wss://")===0)U="https"+U.slice(3);',
    'const ai=U.indexOf("/");const hp=U.slice(0,ai).split(":");const ppath=U.slice(ai);',
    "function done(o){process.stdout.write(JSON.stringify(o)+String.fromCharCode(10),function(){process.exit(0)})}",
    'const key=crypto.randomBytes(16).toString("base64");',
    'const req=http.request({host:hp[0],port:hp[1]||80,path:ppath,headers:{Connection:"Upgrade",Upgrade:"websocket","Sec-WebSocket-Key":key,"Sec-WebSocket-Version":"13"}});',
    'req.on("error",function(e){done({error:"ws:"+e.message})});req.end();',
    'const t=setTimeout(function(){done({error:"timeout:120s\u5185\u672A\u6293\u5230\u767B\u5F55Cookie,\u8BF7\u786E\u8BA4\u5DF2\u5728Chrome\u91CC\u767B\u5F55\u96EA\u7403"})},120000);',
    'req.on("upgrade",function(res,socket,head){',
    "  let buf=head&&head.length?Buffer.from(head):Buffer.alloc(0);let mid=0;const pend={};",
    "  function send(op,s){const p=Buffer.from(s);const m=crypto.randomBytes(4);let h;",
    "    if(p.length<126){h=Buffer.alloc(2);h[1]=128|p.length}",
    "    else if(p.length<65536){h=Buffer.alloc(4);h[1]=128|126;h.writeUInt16BE(p.length,2)}",
    "    else{h=Buffer.alloc(10);h[1]=128|127;h.writeUInt32BE(0,2);h.writeUInt32BE(p.length,6)}",
    "    h[0]=128|op;const fr=Buffer.alloc(p.length);for(let i=0;i<p.length;i++)fr[i]=p[i]^m[i%4];",
    "    socket.write(Buffer.concat([h,m,fr]))}",
    "  function call(method,params){mid++;pend[mid]=1;send(1,JSON.stringify({id:mid,method:method,params:params||{}}))}",
    '  function probe(ck,src){if(ck&&ck.indexOf("xq_a_token=")>=0){clearTimeout(t);done({cookie:ck,source:src})}}',
    "  function onMsg(s){let m;try{m=JSON.parse(s)}catch(e){return}",
    "    if(m.id&&pend[m.id]){delete pend[m.id]}",
    '    if(m.method==="Network.requestWillBeSent"&&m.params&&m.params.request){',
    '      const u=String(m.params.request.url||"");',
    '      if(u.indexOf("xueqiu.com")>=0){const h=m.params.request.headers||{};probe(h["Cookie"]||h["cookie"]||"","request")}}',
    '    if(m.method==="Network.requestWillBeSentExtraInfo"&&m.params&&m.params.headers){',
    '      const h=m.params.headers;probe(h["Cookie"]||h["cookie"]||"","extraInfo")}}',
    "  function parse(){",
    "    while(buf.length>=2){",
    "      const op=buf[0]&15;const msk=(buf[1]&128)!==0;let len=buf[1]&127;let off=2;",
    "      if(len===126){if(buf.length<4)return;len=buf.readUInt16BE(2);off=4}",
    "      else if(len===127){if(buf.length<10)return;len=Number(buf.readBigUInt64BE(2));off=10}",
    "      if(msk)off+=4;",
    "      if(buf.length<off+len)return;",
    "      const pl=buf.slice(off,off+len);buf=buf.slice(off+len);",
    '      if(op===1||op===2)onMsg(pl.toString("utf8"));',
    "      else if(op===8){process.exit(0)}",
    '      else if(op===9)send(10,"")}}',
    '  socket.on("data",function(c){buf=Buffer.concat([buf,c]);parse()});',
    '  socket.on("error",function(){done({error:"socket"})});',
    '  call("Network.enable");call("Page.enable");',
    '  setInterval(function(){call("Page.reload",{ignoreCache:false})},25000);',
    "});"
  ].join("\n");
  let chromeLoginJob = null;
  async function actCookieAuto() {
    if (chromeLoginJob) throw new Error("\u5DF2\u6709\u6293\u53D6\u4EFB\u52A1\u5728\u8FD0\u884C\uFF0C\u8BF7\u5728\u5DF2\u6253\u5F00\u7684 Chrome \u7A97\u53E3\u91CC\u5B8C\u6210\u767B\u5F55");
    let releaseJob;
    chromeLoginJob = new Promise(function(r) {
      releaseJob = r;
    });
    const shell0 = getShell();
    let pid = null;
    let tmp = null;
    try {
      if (!shell0) throw new Error("shell \u670D\u52A1\u4E0D\u53EF\u7528\uFF0C\u65E0\u6CD5\u542F\u52A8\u6D4F\u89C8\u5668");
      if (WIN) throw new Error("Windows \u6682\u4E0D\u652F\u6301\u4E00\u952E\u83B7\u53D6\uFF0C\u8BF7\u624B\u52A8\u7C98\u8D34 Cookie");
      const cand = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser"
      ];
      let chrome = null;
      for (let i = 0; i < cand.length; i++) {
        const r2 = await shell0.run(shell0.resolve({ command: 'test -x "' + cand[i] + '" && echo yes || echo no', timeoutMs: 3e3 })).catch(function() {
          return null;
        });
        if (r2 && r2.exitCode === 0 && String(r2.stdout.text || "").trim() === "yes") {
          chrome = cand[i];
          break;
        }
      }
      if (!chrome) {
        const r2 = await shell0.run(shell0.resolve({ command: "command -v google-chrome google-chrome-stable chromium chromium-browser chrome 2>/dev/null | head -1", timeoutMs: 4e3 })).catch(function() {
          return null;
        });
        const t = r2 && r2.exitCode === 0 ? String(r2.stdout.text || "").trim().split("\n")[0] : "";
        if (t) chrome = t;
      }
      if (!chrome) throw new Error("\u672A\u627E\u5230 Chrome/Chromium\uFF0C\u8BF7\u5B89\u88C5\u540E\u91CD\u8BD5\u6216\u624B\u52A8\u7C98\u8D34 Cookie");
      {
        const r2 = await shell0.run(shell0.resolve({ command: "mktemp -d", timeoutMs: 5e3 }));
        if (r2.exitCode !== 0) throw new Error("mktemp \u5931\u8D25");
        tmp = String(r2.stdout.text || "").trim();
      }
      {
        const cmd2 = 'nohup "' + chrome + '" --remote-debugging-port=0 --user-data-dir="' + tmp + '" --no-first-run --no-default-browser-check --disable-background-timer-throttling --disable-features=TranslateUI "https://xueqiu.com" >/dev/null 2>&1 & disown; echo $!';
        const r2 = await shell0.run(shell0.resolve({ command: cmd2, timeoutMs: 8e3 })).catch(function() {
          return null;
        });
        if (r2 && r2.exitCode === 0) {
          const lines = String(r2.stdout.text || "").trim().split("\n");
          pid = lines[lines.length - 1].trim();
        }
      }
      if (!pid || !/^\d+$/.test(pid)) throw new Error("Chrome \u542F\u52A8\u5931\u8D25\uFF08\u672A\u53D6\u5230 pid\uFF09");
      let port = null;
      for (let i = 0; i < 40; i++) {
        await delay(500);
        const r2 = await shell0.run(shell0.resolve({ command: 'head -1 "' + tmp + '/DevToolsActivePort" 2>/dev/null', timeoutMs: 3e3 })).catch(function() {
          return null;
        });
        const t = r2 && r2.exitCode === 0 ? String(r2.stdout.text || "").trim() : "";
        if (/^\d+$/.test(t)) {
          port = t;
          break;
        }
      }
      if (!port) throw new Error("Chrome CDP 20s \u5185\u672A\u5C31\u7EEA");
      let wsUrl = null;
      {
        const text = await curl("http://127.0.0.1:" + port + "/json/list");
        let list = [];
        try {
          list = JSON.parse(text);
        } catch (e) {
          list = [];
        }
        if (Array.isArray(list)) {
          for (let i = 0; i < list.length; i++) {
            const t = list[i];
            if (t && t.type === "page" && String(t.url || "").indexOf("xueqiu.com") >= 0 && t.webSocketDebuggerUrl) {
              wsUrl = t.webSocketDebuggerUrl;
              break;
            }
          }
          if (!wsUrl) for (let i = 0; i < list.length; i++) {
            const t = list[i];
            if (t && t.type === "page" && t.webSocketDebuggerUrl) {
              wsUrl = t.webSocketDebuggerUrl;
              break;
            }
          }
        }
      }
      if (!wsUrl) throw new Error("\u672A\u627E\u5230\u96EA\u7403\u9875\u9762\u8C03\u8BD5\u76EE\u6807");
      const cmd = "XQ_WS='" + wsUrl + "' node -e '" + XQ_CDP_WORKER + "'";
      const r = await shell0.run(shell0.resolve({ command: cmd, timeoutMs: 13e4, stdoutMaxBytes: 65536 })).catch(function(e) {
        return { exitCode: -1, stdout: { text: "" }, err: String(e) };
      });
      let out = {};
      try {
        const lines = String(r && r.stdout && r.stdout.text || "").trim().split("\n").filter(Boolean);
        out = JSON.parse(lines[lines.length - 1] || "{}");
      } catch (e) {
        out = {};
      }
      if (!out || !out.cookie) {
        throw new Error("\u672A\u80FD\u6293\u5230\u767B\u5F55 Cookie\uFF08" + (out && out.error ? out.error : "exit " + r.exitCode) + "\uFF09\u2014\u2014\u8BF7\u786E\u8BA4\u5728\u5F39\u51FA\u7684 Chrome \u7A97\u53E3\u91CC\u5DF2\u767B\u5F55\u96EA\u7403");
      }
      const result = await actLoginSave({ cookie: out.cookie });
      return { ok: true, source: out.source || "cdp", screenName: result.screenName, uid: result.uid, symbols: result.symbols };
    } finally {
      if (pid) {
        try {
          await shell0.run(shell0.resolve({ command: "kill " + pid + " 2>/dev/null", timeoutMs: 3e3 }));
        } catch (e) {
        }
      }
      if (tmp) {
        try {
          await shell0.run(shell0.resolve({ command: 'rm -rf "' + tmp + '"', timeoutMs: 5e3 }));
        } catch (e) {
        }
      }
      chromeLoginJob = null;
      releaseJob();
    }
  }
  async function actWatchlistPull() {
    const lg = await loadLogin();
    if (!lg) throw new Error("\u672A\u767B\u5F55\uFF1A\u8BF7\u5148\u5728\u300C\u8D26\u53F7\u300D\u4E2D\u7C98\u8D34 Cookie \u767B\u5F55");
    const changed = await maybeAutoSync(true);
    if (changed === false) {
      const cloud = await fetchCloudWatchlist().catch(function() {
        return { symbols: [] };
      });
      if (!cloud.symbols.length) throw new Error("\u540C\u6B65\u5931\u8D25\uFF1A\u65E0\u6CD5\u83B7\u53D6\u4E91\u7AEF\u81EA\u9009\uFF08Cookie \u53EF\u80FD\u5DF2\u8FC7\u671F\uFF09");
    }
    return { symbols: (watchlist || {}).symbols || [] };
  }
  async function loadUiState() {
    if (uiState) return uiState;
    uiState = { pos: null, tab: "market", minimized: false };
    const fs = g.get("fs");
    const sp = g.get("sandboxPolicy");
    const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null;
    if (fs && root) {
      try {
        const target = await fs.resolve(".xueqiu-ui-state.json", { cwd: root });
        const text = await fs.readText(target);
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === "object") uiState = parsed;
      } catch (e) {
      }
    }
    return uiState;
  }
  async function saveUiState() {
    const fs = g.get("fs");
    const sp = g.get("sandboxPolicy");
    const root = sp && sp.workspaceRoot ? sp.workspaceRoot : null;
    if (!fs || !root) return;
    try {
      const target = await fs.resolve(".xueqiu-ui-state.json", { cwd: root });
      await fs.writeText(target, JSON.stringify(uiState));
    } catch (e) {
    }
  }
  const SETTINGS_LIMITS = {
    marketIntervalSec: { min: 5, max: 300, def: 20 },
    // 行情轮询（盘中；休市自动 ×3）
    contentIntervalSec: { min: 10, max: 600, def: 60 }
    // 热榜/快讯轮询（盘中；休市自动 ×3）
  };
  function normSettings(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    function clampInt(key) {
      const lim = SETTINGS_LIMITS[key];
      const n = Number(src[key]);
      if (!isFinite(n)) return lim.def;
      return Math.min(Math.max(Math.round(n), lim.min), lim.max);
    }
    return {
      autoRefresh: src.autoRefresh === void 0 ? true : src.autoRefresh === true,
      marketIntervalSec: clampInt("marketIntervalSec"),
      contentIntervalSec: clampInt("contentIntervalSec"),
      flash: src.flash === void 0 ? true : src.flash === true
    };
  }
  async function settingsIntervalMs(key) {
    try {
      const s = await loadUiState();
      const n = s && s.settings ? Number(s.settings[key]) : NaN;
      return isFinite(n) && n > 0 ? n * 1e3 : null;
    } catch (e) {
      return null;
    }
  }
  function ttlFollow(intervalMs, floorMs, capMs) {
    if (intervalMs === null) return capMs;
    return Math.max(floorMs, Math.min(capMs, intervalMs - 500));
  }
  async function actUiGet() {
    const s = await loadUiState();
    const hNum = Number(s.dockH);
    const validTabs = ["market", "hot", "search", "news", "follow"];
    return {
      settings: normSettings(s.settings),
      // 损坏状态文件的非法 tab 一律回退（防类型穿透）
      tab: typeof s.tab === "string" && validTabs.indexOf(s.tab) >= 0 ? s.tab : "market",
      // v1.22.8 引入回归：open 字段曾被上一行的行尾注释吞掉，导致客户端刷新后不恢复面板开合状态
      open: s.open !== false,
      dockH: s.dockH !== void 0 && isFinite(hNum) && hNum >= 160 && hNum <= 1200 ? hNum : null,
      badgeW: s.badgeW !== void 0 && isFinite(Number(s.badgeW)) && Number(s.badgeW) >= 120 && Number(s.badgeW) <= 480 ? Number(s.badgeW) : null,
      badgePos: s.badgePos && isFinite(Number(s.badgePos.x)) && isFinite(Number(s.badgePos.y)) ? { x: Number(s.badgePos.x), y: Number(s.badgePos.y) } : null,
      // sidebar 变体新增：右侧抽屉开合/宽度 + 浮窗徽章显隐
      sidebarOpen: s.sidebarOpen === true,
      sidebarW: s.sidebarW !== void 0 && isFinite(Number(s.sidebarW)) && Number(s.sidebarW) >= 280 && Number(s.sidebarW) <= 720 ? Number(s.sidebarW) : null,
      badgeVisible: s.badgeVisible === true
    };
  }
  async function actUiSet(args) {
    const s = await loadUiState();
    if (args.tab !== void 0) s.tab = String(args.tab);
    if (args.open !== void 0) s.open = !!args.open;
    if (args.badgePos && typeof args.badgePos === "object" && isFinite(Number(args.badgePos.x)) && isFinite(Number(args.badgePos.y))) {
      s.badgePos = { x: Number(args.badgePos.x), y: Number(args.badgePos.y) };
    }
    if (args.dockH !== void 0) {
      if (args.dockH === null) {
        s.dockH = null;
      } else {
        const dh = Number(args.dockH);
        if (isFinite(dh)) s.dockH = Math.min(Math.max(dh, 160), 1200);
      }
    }
    if (args.badgeW !== void 0) {
      if (args.badgeW === null) {
        s.badgeW = null;
      } else {
        const bw = Number(args.badgeW);
        if (isFinite(bw)) s.badgeW = Math.min(Math.max(bw, 120), 480);
      }
    }
    if (args.sidebarOpen !== void 0) s.sidebarOpen = !!args.sidebarOpen;
    if (args.badgeVisible !== void 0) s.badgeVisible = !!args.badgeVisible;
    if (args.settings && typeof args.settings === "object") {
      const cur = normSettings(s.settings);
      const p = args.settings;
      if (p.autoRefresh !== void 0) cur.autoRefresh = p.autoRefresh === true;
      if (p.marketIntervalSec !== void 0) {
        const lim = SETTINGS_LIMITS.marketIntervalSec;
        const n = Number(p.marketIntervalSec);
        if (isFinite(n)) cur.marketIntervalSec = Math.min(Math.max(Math.round(n), lim.min), lim.max);
      }
      if (p.contentIntervalSec !== void 0) {
        const lim = SETTINGS_LIMITS.contentIntervalSec;
        const n = Number(p.contentIntervalSec);
        if (isFinite(n)) cur.contentIntervalSec = Math.min(Math.max(Math.round(n), lim.min), lim.max);
      }
      if (p.flash !== void 0) cur.flash = p.flash === true;
      s.settings = cur;
    }
    if (args.sidebarW !== void 0) {
      if (args.sidebarW === null) {
        s.sidebarW = null;
      } else {
        const sw = Number(args.sidebarW);
        if (isFinite(sw)) s.sidebarW = Math.min(Math.max(sw, 280), 720);
      }
    }
    await saveUiState();
    return { ok: true };
  }
  const dispatch = {
    quote: actQuote,
    quoteDetail: actQuoteDetail,
    kline: actKline,
    minute: actMinute,
    hot: actHot,
    search: actSearch,
    searchPosts: actSearchPosts,
    news: actNews,
    timeline: actTimeline,
    comments: actComments,
    kol: actKOL,
    user: actUser,
    finance: actFinance,
    "watchlist.get": actWatchlistGet,
    "watchlist.add": actWatchlistAdd,
    "watchlist.remove": actWatchlistRemove,
    "watchlist.pull": actWatchlistPull,
    "login.status": actLoginStatus,
    "login.save": actLoginSave,
    "login.logout": actLoginLogout,
    "cookie.auto": actCookieAuto,
    "ui.get": actUiGet,
    "ui.set": actUiSet,
    debug: async function() {
      return { running, waiters: waiters.length, inflight: Array.from(inflight.keys()), cacheKeys: cache.size, cookie: state.cookie ? "set" : "none", login: login ? "uid=" + (login.uid || "?") : "anonymous" };
    }
  };
  async function handleCall(req) {
    const reqObj = req && typeof req === "object" ? req : {};
    const action = reqObj.action;
    const args = reqObj.args || {};
    if (!dispatch[action]) return { ok: false, error: "\u672A\u77E5\u64CD\u4F5C: " + action };
    try {
      const data = await dispatch[action](args);
      return { ok: true, data: sanitize(data) };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }
  g.webServer.register({
    kind: "prefix",
    path: "/xq-rpc",
    handler: async function(req, res) {
      const hostHeader = String(req.headers.host || "");
      const origin = req.headers.origin ? String(req.headers.origin) : "";
      const hostAuth = hostHeader.replace(/:\d+$/, "");
      const loopback = hostAuth === "127.0.0.1" || hostAuth === "localhost" || hostAuth === "[::1]" || hostAuth === "::1";
      if (!loopback) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      if (!origin || origin !== "http://" + hostHeader && origin !== "https://" + hostHeader) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      const chunks = [];
      let received = 0;
      for await (const c of req) {
        received += c.length;
        if (received > 1048576) {
          res.writeHead(413);
          res.end("payload too large");
          return;
        }
        chunks.push(c);
      }
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch (e) {
        body = {};
      }
      const result = await handleCall(body);
      const text = JSON.stringify(result);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(text);
    }
  });
  function xqToolOutput() {
    return {
      schema: { type: "string" },
      render: function(_args, value) {
        return [{ type: "text", text: String(value) }];
      }
    };
  }
  function xqIso(ms) {
    const d = new Date(Number(ms));
    if (isNaN(d.getTime())) return null;
    const p = function(n) {
      return (n < 10 ? "0" : "") + n;
    };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }
  const XQ_AGENT_TOOLS = [
    {
      name: "xueqiu_quote",
      description: '\u83B7\u53D6\u80A1\u7968/\u6307\u6570\u5B9E\u65F6\u884C\u60C5\u5FEB\u7167\uFF08\u96EA\u7403\u6570\u636E\u6E90\uFF0C\u652F\u6301A\u80A1/\u6E2F\u80A1/\u7F8E\u80A1/\u6307\u6570/ETF\uFF09\u3002\n\n\u4F55\u65F6\u4F7F\u7528\uFF1A\u7528\u6237\u95EE"XX\u73B0\u5728\u591A\u5C11\u94B1"\u3001"XX\u4ECA\u5929\u6DA8\u8DCC\u591A\u5C11"\u3001"XX\u5E02\u503C/\u5E02\u76C8\u7387\u591A\u5C11"\uFF0C\u6216\u9700\u8981\u591A\u53EA\u80A1\u7968\u7684\u5F53\u524D\u4EF7\u683C\u505A\u5BF9\u6BD4\u3001\u8BA1\u7B97\u6301\u4ED3\u5E02\u503C\u65F6\u3002\n\n\u8F93\u5165\uFF1Asymbols \u4E3A\u96EA\u7403\u4EE3\u7801\uFF0C\u9017\u53F7\u5206\u9694\uFF0C\u4E00\u6B21\u6700\u591A 20 \u53EA\u3002\u4EE3\u7801\u683C\u5F0F\uFF1AA\u80A1 SH600519/SZ300750\uFF08\u8D35\u8305\u53F0/\u5B81\u5FB7\uFF09\uFF0C\u6E2F\u80A1 00700\uFF08\u817E\u8BAF\uFF09\uFF0C\u7F8E\u80A1 AAPL/TSLA\uFF0C\u6307\u6570 SH000001\uFF08\u4E0A\u8BC1\uFF09\u3002\u7528\u6237\u53EA\u8BF4\u4E2D\u6587\u540D\u6216 ticker \u65F6\uFF0C\u5148\u7528 xueqiu_search \u67E5\u4EE3\u7801\u3002\n\n\u8F93\u51FA\uFF1A\u6BCF\u53EA\u8FD4\u56DE symbol\u3001name\u3001current\uFF08\u73B0\u4EF7\uFF09\u3001percent\uFF08\u6DA8\u8DCC\u5E45%\uFF09\u3001chg\uFF08\u6DA8\u8DCC\u989D\uFF09\u3001open/high/low\u3001last_close\uFF08\u6628\u6536\uFF09\u3001volume/amount\uFF08\u91CF/\u989D\uFF09\u3001market_capital\uFF08\u5E02\u503C\uFF09\u3001pe_ttm\u3001pb\u3001turnover_rate\u3002\u6E2F\u80A1\u7F8E\u80A1\u5B9E\u65F6\uFF0CA\u80A1\u76D8\u4E2D\u5B9E\u65F6\u3002',
      parameters: {
        type: "object",
        properties: {
          symbols: { type: "string", description: '\u96EA\u7403\u4EE3\u7801\uFF0C\u9017\u53F7\u5206\u9694\uFF0C\u5982 "SH600519,00700,AAPL"' }
        },
        required: ["symbols"],
        additionalProperties: true
      },
      output: xqToolOutput(),
      timeoutMs: 3e4,
      async execute(args) {
        const list = String(args.symbols || "").split(",").map(function(s) {
          return s.trim();
        }).filter(Boolean).slice(0, 20);
        const r = await actQuote({ symbols: list });
        const rows = (r.list || []).map(function(q) {
          return {
            symbol: q.symbol,
            name: q.name,
            current: q.current,
            percent: q.percent,
            chg: q.chg,
            open: q.open,
            last_close: q.last_close,
            high: q.high,
            low: q.low,
            volume: q.volume,
            amount: q.amount,
            market_capital: q.market_capital,
            pe_ttm: q.pe_ttm,
            pb: q.pb,
            turnover_rate: q.turnover_rate
          };
        });
        return JSON.stringify({ status: r.status, count: rows.length, list: rows });
      }
    },
    {
      name: "xueqiu_kline",
      description: '\u83B7\u53D6\u5386\u53F2K\u7EBF\uFF08OHLCV + \u6DA8\u8DCC\u5E45\uFF09\uFF0C\u7528\u4E8E\u8D70\u52BF\u5206\u6790\u548C\u6280\u672F\u8BA1\u7B97\u3002\n\n\u4F55\u65F6\u4F7F\u7528\uFF1A\u7528\u6237\u95EE"XX\u6700\u8FD1\u7684\u8D70\u52BF"\u3001"\u6700\u8FD1\u4E00\u4E2A\u6708\u6DA8\u4E86\u591A\u5C11"\uFF0C\u6216\u9700\u8981\u8BA1\u7B97\u5747\u7EBF/\u533A\u95F4\u6DA8\u8DCC\u5E45/\u6CE2\u52A8\u7387\u7B49\u6280\u672F\u6307\u6807\u65F6\u3002\u53EA\u8981\u6700\u65B0\u4EF7\u683C\u5C31\u591F\u7684\u8BDD\u7528 xueqiu_quote\uFF0C\u522B\u62C9K\u7EBF\u3002\n\n\u8F93\u5165\uFF1Asymbol \u4E3A\u5355\u53EA\u96EA\u7403\u4EE3\u7801\uFF08\u5982 SH600519\uFF09\uFF1Bperiod \u53EF\u9009 1m/5m/15m/30m/60m/day/week/month\uFF08\u9ED8\u8BA4 day\uFF09\uFF1Bcount 5\u2013250 \u6839\uFF08\u9ED8\u8BA4 60\uFF0C\u542B\u6700\u65B0\u4E00\u6839\uFF09\u3002\n\n\u8F93\u51FA\uFF1A\u6309\u65F6\u95F4\u5347\u5E8F\u7684\u6570\u7EC4\uFF0C\u6BCF\u6839\u542B time\uFF08\u672C\u5730\u65F6\u533A ISO\uFF09\u3001open/high/low/close\u3001volume\u3001percent\uFF08\u8BE5\u6839\u6DA8\u8DCC\u5E45%\uFF09\u3002\u53EF\u76F4\u63A5\u7528\u4E8E\u8BA1\u7B97\u533A\u95F4\u6DA8\u8DCC = (\u672B\u6839 close / \u9996\u6839\u524D\u6536\u76D8 - 1)\u3002',
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "\u96EA\u7403\u4EE3\u7801\uFF0C\u5982 SH600519" },
          period: { type: "string", enum: ["1m", "5m", "15m", "30m", "60m", "day", "week", "month"], description: "K\u7EBF\u5468\u671F\uFF0C\u9ED8\u8BA4 day" },
          count: { type: "number", description: "\u8FD4\u56DE\u6839\u6570 5\u2013250\uFF0C\u9ED8\u8BA4 60" }
        },
        required: ["symbol"],
        additionalProperties: true
      },
      output: xqToolOutput(),
      timeoutMs: 3e4,
      async execute(args) {
        const r = await actKline({
          symbol: String(args.symbol || ""),
          period: String(args.period || "day"),
          count: Math.min(Math.max(parseInt(args.count, 10) || 60, 5), 250)
        });
        const rows = (r.rows || []).map(function(k) {
          return { time: xqIso(k.timestamp), open: k.open, high: k.high, low: k.low, close: k.close, volume: k.volume, percent: k.percent };
        });
        if (!rows.length) return JSON.stringify({ error: "\u65E0K\u7EBF\u6570\u636E\uFF08\u68C0\u67E5\u4EE3\u7801\u662F\u5426\u6B63\u786E\uFF0C\u5982 SH600519\uFF09" });
        return JSON.stringify({ symbol: String(args.symbol || ""), period: String(args.period || "day"), count: rows.length, rows });
      }
    },
    {
      name: "xueqiu_search",
      description: '\u6309\u540D\u79F0/\u62FC\u97F3/\u4EE3\u7801\u641C\u7D22\u96EA\u7403\u8BC1\u5238\uFF0C\u628A\u7528\u6237\u53E3\u4E2D\u7684\u80A1\u7968\u540D\u89E3\u6790\u4E3A\u96EA\u7403\u4EE3\u7801\u3002\n\n\u4F55\u65F6\u4F7F\u7528\uFF1A\u7528\u6237\u63D0\u5230\u80A1\u7968\u4E2D\u6587\u540D\uFF08"\u8305\u53F0"\u3001"\u817E\u8BAF"\uFF09\u3001ticker\uFF08"AAPL"\u3001"TSLA"\uFF09\u6216\u7EAF\u4EE3\u7801\uFF08"600519"\uFF09\uFF0C\u800C\u4F60\u4E0D\u786E\u5B9A\u5BF9\u5E94\u7684\u96EA\u7403\u4EE3\u7801\u65F6\uFF0C\u5148\u8C03\u672C\u5DE5\u5177\u518D\u8C03 xueqiu_quote / xueqiu_kline\u3002\u652F\u6301A\u80A1/\u6E2F\u80A1/\u7F8E\u80A1/\u6307\u6570/ETF\u3002\n\n\u8F93\u5165\uFF1Aq \u4E3A\u641C\u7D22\u8BCD\uFF08\u4E2D\u6587\u540D\u3001\u5168\u62FC\u5982 maotai\u3001\u4EE3\u7801\u6216 ticker\uFF09\u3002\n\n\u8F93\u51FA\uFF1A\u5019\u9009\u5217\u8868\uFF08\u4EE3\u7801+\u540D\u79F0\uFF09\uFF0C\u6309\u76F8\u5173\u5EA6\u6392\u5E8F\uFF1B\u540C\u540D/\u8FD1\u4F3C\u540D\u591A\u53EA\u65F6\u53D6\u7B2C\u4E00\u6761\u6216\u591A\u6761\u5E76\u5217\u8BA9\u7528\u6237\u786E\u8BA4\u3002',
      parameters: {
        type: "object",
        properties: {
          q: { type: "string", description: "\u641C\u7D22\u8BCD\uFF1A\u4E2D\u6587\u540D\u3001\u62FC\u97F3\u3001\u4EE3\u7801\u6216 ticker" }
        },
        required: ["q"],
        additionalProperties: true
      },
      output: xqToolOutput(),
      timeoutMs: 3e4,
      async execute(args) {
        const r = await actSearch({ q: String(args.q || ""), count: 10 });
        return JSON.stringify({ count: (r.list || []).length, list: r.list || [] });
      }
    },
    {
      name: "xueqiu_hot",
      description: '\u83B7\u53D6\u96EA\u7403\u70ED\u95E8\u80A1\u7968\u699C\uFF08\u6309\u793E\u533A\u8BA8\u8BBA\u70ED\u5EA6\u6392\u540D\uFF0C\u975E\u6DA8\u5E45\u699C\uFF09\u3002\n\n\u4F55\u65F6\u4F7F\u7528\uFF1A\u7528\u6237\u95EE"\u4ECA\u5929\u4EC0\u4E48\u80A1\u7968\u6700\u706B"\u3001"\u5927\u5BB6\u5728\u8BA8\u8BBA\u4EC0\u4E48\u80A1\u7968"\u3001"\u96EA\u7403\u70ED\u699C"\uFF0C\u6216\u60F3\u4E86\u89E3\u5F53\u524D\u5E02\u573A\u5173\u6CE8\u5EA6\u96C6\u4E2D\u5728\u54EA\u91CC\u65F6\u3002\n\n\u8F93\u5165\uFF1Amarket \u53EF\u9009 cn\uFF08A\u80A1\uFF0C\u9ED8\u8BA4\uFF09/ hk\uFF08\u6E2F\u80A1\uFF09/ us\uFF08\u7F8E\u80A1\uFF09/ global\uFF08\u5168\u7403\uFF09\uFF1Bsize 1\u201330 \u6761\uFF08\u9ED8\u8BA4 10\uFF09\u3002\n\n\u8F93\u51FA\uFF1A\u6BCF\u6761\u542B symbol\u3001name\u3001current\u3001percent\u3001rank_change\uFF08\u6392\u540D\u53D8\u5316\uFF0C\u6B63\u6570=\u70ED\u5EA6\u4E0A\u5347\uFF09\u3002\u6CE8\u610F\u8FD9\u662F\u70ED\u5EA6\u699C\uFF1A\u4E0B\u8DCC\u7684\u80A1\u7968\u8BA8\u8BBA\u6FC0\u70C8\u4E5F\u4F1A\u4E0A\u699C\u3002',
      parameters: {
        type: "object",
        properties: {
          market: { type: "string", enum: ["cn", "hk", "us", "global"], description: "\u5E02\u573A\uFF0C\u9ED8\u8BA4 cn" },
          size: { type: "number", description: "\u8FD4\u56DE\u6761\u6570 1\u201330\uFF0C\u9ED8\u8BA4 10" }
        },
        required: [],
        additionalProperties: true
      },
      output: xqToolOutput(),
      timeoutMs: 3e4,
      async execute(args) {
        const r = await actHot({
          market: String(args.market || "cn"),
          size: Math.min(Math.max(parseInt(args.size, 10) || 10, 1), 30)
        });
        const rows = (r.list || []).map(function(h) {
          return { symbol: h.symbol, name: h.name, current: h.current, percent: h.percent, rank_change: h.rank_change };
        });
        return JSON.stringify({ market: String(args.market || "cn"), count: rows.length, list: rows });
      }
    },
    {
      name: "xueqiu_news",
      description: '\u83B7\u53D6\u96EA\u74037\xD724\u5B9E\u65F6\u8D22\u7ECF\u5FEB\u8BAF\u6D41\uFF08A\u80A1/\u6E2F\u7F8E\u80A1/\u5B8F\u89C2\uFF09\u3002\n\n\u4F55\u65F6\u4F7F\u7528\uFF1A\u7528\u6237\u95EE"\u4ECA\u5929\u6709\u4EC0\u4E48\u8D22\u7ECF\u65B0\u95FB"\u3001"\u76D8\u4E2D\u6709\u4EC0\u4E48\u6D88\u606F"\u3001"\u521A\u624D\u53D1\u751F\u4E86\u4EC0\u4E48"\uFF0C\u6216\u9700\u8981\u5E02\u573A\u80CC\u666F\u4FE1\u606F\u8F85\u52A9\u89E3\u8BFB\u884C\u60C5\u65F6\u3002\n\n\u8F93\u5165\uFF1Acount 1\u201330 \u6761\uFF08\u9ED8\u8BA4 15\uFF0C\u4E0A\u6E38\u6BCF\u9875\u7EA6 10 \u6761\uFF0C\u8D85\u51FA\u65F6\u81EA\u52A8\u5411\u540E\u7FFB\u9875\u8865\u8DB3\uFF09\uFF1Bmax_id \u4E3A\u7FFB\u9875\u6E38\u6807\u2014\u2014\u9700\u8981\u770B\u66F4\u65E9\u7684\u5386\u53F2\u65F6\uFF0C\u4F20\u4E0A\u4E00\u9875\u8FD4\u56DE\u7684 oldest_id\u3002\n\n\u8F93\u51FA\uFF1A\u6309\u65F6\u95F4\u964D\u5E8F\u7684\u5FEB\u8BAF\u6570\u7EC4\uFF0C\u6BCF\u6761\u542B time\u3001text\u3001mark\uFF081=\u91CD\u8981\uFF0C\u5176\u4F59\u4E3A\u666E\u901A\uFF09\uFF1B\u8FD4\u56DE\u503C\u5E26 oldest_id \u4F9B\u7EE7\u7EED\u7FFB\u9875\u3002',
      parameters: {
        type: "object",
        properties: {
          count: { type: "number", description: "\u8FD4\u56DE\u6761\u6570 1\u201330\uFF0C\u9ED8\u8BA4 15" },
          max_id: { type: "number", description: "\u7FFB\u9875\u6E38\u6807\uFF1A\u4E0A\u4E00\u9875\u6700\u65E7\u4E00\u6761\u7684 id" }
        },
        required: [],
        additionalProperties: true
      },
      output: xqToolOutput(),
      timeoutMs: 3e4,
      async execute(args) {
        const want = Math.min(Math.max(parseInt(args.count, 10) || 15, 1), 30);
        const rows = [];
        let cursor = args.max_id;
        for (let page = 0; page < 3 && rows.length < want; page++) {
          const r = await actNews({ count: 30, max_id: cursor });
          const items = r.items || [];
          if (!items.length) break;
          for (let i = 0; i < items.length && rows.length < want; i++) {
            const n = items[i];
            rows.push({ id: n.id, time: xqIso(n.created_at), mark: n.mark, text: String(n.text || "").slice(0, 160) });
          }
          cursor = items[items.length - 1].id;
        }
        return JSON.stringify({ count: rows.length, oldest_id: rows.length ? rows[rows.length - 1].id : null, items: rows });
      }
    },
    {
      name: "xueqiu_kol",
      description: '\u67E5\u8BE2\u67D0\u53EA\u80A1\u7968\u5728\u96EA\u7403\u793E\u533A\u8BA8\u8BBA\u6700\u70ED\u7684\u6295\u8D44\u5927V\uFF08KOL\uFF09\uFF0C\u4E86\u89E3\u806A\u660E\u94B1\u7684\u5173\u6CE8\u9762\u3002\n\n\u4F55\u65F6\u4F7F\u7528\uFF1A\u7528\u6237\u95EE"XX\u6709\u54EA\u4E9B\u5927V\u5728\u5173\u6CE8"\u3001"\u96EA\u7403\u4E0A\u8C01\u5728\u8BA8\u8BBAXX"\uFF0C\u6216\u60F3\u4ECE\u793E\u533A\u89C6\u89D2\u8BC4\u4F30\u4E00\u53EA\u80A1\u7968\u7684\u5173\u6CE8\u8D28\u91CF\u65F6\u3002\n\n\u8F93\u5165\uFF1Asymbol \u4E3A\u96EA\u7403\u4EE3\u7801\uFF08\u5982 SH600519\uFF0C\u4E0D\u786E\u5B9A\u5C31\u7528 xueqiu_search \u67E5\uFF09\uFF1Bcount 1\u201310 \u6761\uFF08\u9ED8\u8BA4 8\uFF09\u3002\n\n\u8F93\u51FA\uFF1AKOL \u5217\u8868\uFF0C\u6BCF\u6761\u542B screen_name\uFF08\u6635\u79F0\uFF09\u3001followers_count\uFF08\u7C89\u4E1D\u6570\uFF09\u3001verified\uFF08\u662F\u5426\u8BA4\u8BC1\uFF09\u3001description\uFF08\u7B80\u4ECB\uFF09\u3002',
      parameters: {
        type: "object",
        properties: {
          symbol: { type: "string", description: "\u96EA\u7403\u4EE3\u7801\uFF0C\u5982 SH600519" },
          count: { type: "number", description: "\u8FD4\u56DE\u6761\u6570 1\u201310\uFF0C\u9ED8\u8BA4 8" }
        },
        required: ["symbol"],
        additionalProperties: true
      },
      output: xqToolOutput(),
      timeoutMs: 3e4,
      async execute(args) {
        const r = await actKOL({
          symbol: String(args.symbol || ""),
          count: Math.min(Math.max(parseInt(args.count, 10) || 8, 1), 10)
        });
        const rows = (r.list || []).map(function(u) {
          return { screen_name: u.screen_name, followers_count: u.followers_count, verified: !!u.verified, description: String(u.description || "").slice(0, 80) };
        });
        return JSON.stringify({ symbol: String(args.symbol || ""), count: rows.length, list: rows });
      }
    }
  ];
  function wrapToolSpec(spec) {
    const raw = spec.execute;
    if (!raw) return spec;
    return Object.assign({}, spec, { execute: function(args) {
      return raw.call(this, args || {});
    } });
  }
  for (let i = 0; i < XQ_AGENT_TOOLS.length; i++) {
    const spec = XQ_AGENT_TOOLS[i];
    g.tools.register(wrapToolSpec(spec));
  }
}
export {
  apply,
  inject,
  name
};
