import SqliteDbCore from '@/renderer/service/core/SqliteDbCore';
import { TranslateHistory, TranslateStats } from '@/renderer/model/translate/TranslateHistory';

export class TranslateHistoryManager {
    private readonly tableName = 'translate_history';

    // Values are passed as bound parameters; do not quote them again.
    private textValue(value: unknown): string {
        return value == null ? '' : String(value);
    }
    //根据id获取实体内容
    async queryHistory(id: number): Promise<TranslateHistory | null> {
        const result = await SqliteDbCore.executeQuery<TranslateHistory>(`
            SELECT * FROM ${this.tableName} WHERE id = ?
        `, [id]);
        return result[0] || null;
    }
    async createHistory(history: Omit<TranslateHistory, 'id'|'createdAt'>): Promise<number> {
        // 对字符串字段统一进行安全处理
        const boundValues = [
            this.textValue(history.sourceFile),
            this.textValue(history.targetFile),
            this.textValue(history.sourceLanguage),
            this.textValue(history.targetLanguage),
            Math.round(history.timeConsumed),
            history.totalPages,
            this.textValue(history.translationEngine),
            this.textValue(history.platformId),
            this.textValue(history.platformName),
            this.textValue(history.modelId),
            this.textValue(history.modelName),
            this.textValue(history.ext1),
            this.textValue(history.ext2),
            this.textValue(history.ext3),
            this.textValue(history.ext4),
            this.textValue(history.ext5)
        ];

        const result = await SqliteDbCore.executeRun(`
            INSERT INTO ${this.tableName} (
                sourceFile, 
                targetFile,
                sourceLanguage,
                targetLanguage,
                timeConsumed,
                totalPages,
                translationEngine,
                platformId,      
                platformName,    
                modelId,        
                modelName,
                ext1,
                ext2,
                ext3,
                ext4,
                ext5
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `, boundValues);
        if (!Number.isSafeInteger(result.lastID) || Number(result.lastID) <= 0) {
            throw new Error('翻译历史未返回有效的记录标识');
        }
        return Number(result.lastID);
    }

    async getPage(pageno = 1, pageSize = 20, biz = 'pdf'): Promise<TranslateHistory[]> {
        const offset = (Math.max(1, pageno) - 1) * pageSize;
        return SqliteDbCore.executeQuery<TranslateHistory>(`
            SELECT * 
            FROM ${this.tableName} 
            WHERE (ext1 = ? OR (? = 'pdf' AND ext1 = ''))
            ORDER BY createdAt DESC, id DESC
            LIMIT ? OFFSET ?
        `, [biz, biz, pageSize, offset]);
    }
    // 获取翻译历史记录的总数
    async getTotalCount(biz = 'pdf'): Promise<number> {
        const result = await SqliteDbCore.executeQuery<{ count: number }>(`
            SELECT COUNT(*) as count
            FROM ${this.tableName}
            WHERE (ext1 = ? OR (? = 'pdf' AND ext1 = ''))
        `, [biz, biz]);
        return result[0]?.count || 0;
    }

    // 按列表的同一顺序定位记录所在页，供结果卡片直接回到本次翻译。
    async getRecordPage(id: number, pageSize = 20, biz = 'pdf'): Promise<number | null> {
        if (!Number.isSafeInteger(id) || id <= 0 || !Number.isInteger(pageSize) || pageSize <= 0) return null;
        const result = await SqliteDbCore.executeQuery<{ position: number }>(`
            SELECT position FROM (
                SELECT id, ROW_NUMBER() OVER (ORDER BY createdAt DESC, id DESC) AS position
                FROM ${this.tableName}
                WHERE (ext1 = ? OR (? = 'pdf' AND ext1 = ''))
            ) WHERE id = ?
        `, [biz, biz, id]);
        const position = Number(result[0]?.position);
        return Number.isInteger(position) && position > 0 ? Math.ceil(position / pageSize) : null;
    }

    // 按翻译引擎统计
    async getTranslateStats(): Promise<TranslateStats[]> {
        return SqliteDbCore.executeQuery<TranslateStats>(`
            SELECT 
                translationEngine as engine,
                SUM(timeConsumed) as totalTime,
                SUM(totalPages) as totalPages
            FROM ${this.tableName}
            GROUP BY translationEngine
        `);
    }

    // 按ID删除历史记录
    async deleteHistory(id: number): Promise<boolean> {
        const result = await SqliteDbCore.executeQuery<{ changes: number }>(`
            DELETE FROM ${this.tableName}
            WHERE id = ?
        `, [id]);
        
        return result[0]?.changes! > 0;
    }

    // 清空所有历史记录
    async clearAllHistories(): Promise<void> {
        await SqliteDbCore.executeQuery(`DELETE FROM ${this.tableName}`);
    }
}
