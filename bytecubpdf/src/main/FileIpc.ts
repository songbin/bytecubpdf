/**
 * 任意路径删除通道已移除：文档类文件生命周期改由主进程 DocumentAssetService
 * 按资产身份与引用租约决策（doc:delete-history / doc:delete-legacy-history）。
 * 保留模块以便未来把可信的受限文件操作集中于此。
 */
export function FileIpcSetup() {
  // 无任意路径文件操作
}
