// @vlln/dsh-plugin-better-sidebar-services 探测器注册表。
// 新语言/运行时在此追加一行即可接入整条链路（发现 → 树 → 启停 → 日志）。
// manifest（dsh.services.json）放最前：清单是权威来源，命中后扫描器跳过其他探测器。
import { manifestDetector } from './manifest'
import { nodeDetector } from './node'
import { javaDetector } from './java'
import type { ServiceDetector } from './types'

/** 全部探测器（按优先级排序：manifest 权威 → node → java）。 */
export const DETECTORS: ServiceDetector[] = [manifestDetector, nodeDetector, javaDetector]
