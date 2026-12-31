import { app } from 'electron';
import path from 'path';
import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import fs from 'fs'; // 静态导入 fs
import BuildPath from './BuildPath';
import { initSysDictTable, createSysDictTable } from './dbtable/SysDict';
import { createChatMessageHistoryTable } from './dbtable/ChatMessageHistory';
import { createChatHistoryTable } from './dbtable/ChatHistory';
import { createFileStoreTable } from './dbtable/FileStore';
import { createLlmPlatforms, initLlmPlatforms } from './dbtable/LlmPlatforms';
import { createLlmModelsTable, initLlmModels, alterLlmModels ,alterLlmModelsData} from './dbtable/LlmModels';
import { createTranslateHistory } from './dbtable/TranslateHistory';
import { createTranslateTerms } from './dbtable/TranslateTerms';
import {AssistantInitData,createAssistantTable} from './dbtable/Assistant'
import { DocumentAssetService } from '@/main/services/document/DocumentAssetService'

export class SqliteDBInit {
    private static instance: SqliteDBInit;
    private dbPath: string = '';
    private db: Database | null = null; // 明确类型
    private initializationStage: 'none' | 'critical' | 'secondary' | 'full' = 'none';
    private stage2Promise: Promise<void> | null = null;
    private criticalPromise: Promise<void> | null = null;
    private connectionEpoch = 0;

    private constructor() { }

    public static getInstance(): SqliteDBInit {
        if (!SqliteDBInit.instance) {
            SqliteDBInit.instance = new SqliteDBInit();
        }
        return SqliteDBInit.instance;
    }

    /**
     * ✨ 快速初始化关键表（启动阶段1）
     * 只创建首屏必需的表，快速让窗口显示
     * 预计耗时：100-300ms
     */
    public async initCriticalTables(): Promise<void> {
        if (this.initializationStage !== 'none' && this.db) {
            console.log('✅ 关键表已初始化，跳过');
            return;
        }
        if (this.criticalPromise) return this.criticalPromise;
        this.criticalPromise = this.performCriticalInit();
        try {
            await this.criticalPromise;
        } finally {
            this.criticalPromise = null;
        }
    }

    private async performCriticalInit(): Promise<void> {
        this.dbPath = BuildPath.getDbPath();
        const startTime = Date.now();

        try {
            if (!this.db) {
                this.db = await open({
                    filename: this.dbPath,
                    driver: sqlite3.Database
                });
            }
            const db = this.db;
            if (!db) throw new Error('数据库连接不可用');
            const epoch = ++this.connectionEpoch;

            console.log(`🚀 [阶段1/3] 初始化关键表...`);

            // 只创建首屏必需的3个表（串行执行，但数量少）
            await createChatMessageHistoryTable(db);
            await createChatHistoryTable(db);
            await createFileStoreTable(db);

            if (this.db !== db || this.connectionEpoch !== epoch) throw new Error('数据库连接在初始化期间关闭，已停止使用旧连接');
            this.initializationStage = 'critical';

            const elapsed = Date.now() - startTime;
            console.log(`✅ [阶段1/3] 关键表初始化完成 (${elapsed}ms)`);
        } catch (err) {
            throw new Error(`关键表初始化失败: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    /**
     * ✨ 延迟初始化非关键表（启动阶段2）
     * 在窗口显示后执行
     * 预计耗时：200-500ms
     */
    public async initSecondaryTables(): Promise<void> {
        if ((this.initializationStage === 'secondary' || this.initializationStage === 'full') && this.db) {
            console.log('✅ 非关键表已初始化，跳过');
            return;
        }

        // 并发调用共享同一个初始化 Promise，避免双连接抢占。
        if (this.stage2Promise) return this.stage2Promise;
        this.stage2Promise = this.performSecondaryInit();
        try {
            await this.stage2Promise;
        } finally {
            this.stage2Promise = null;
        }
    }

    private async performSecondaryInit(): Promise<void> {
        // 确保关键表已初始化
        if (this.initializationStage === 'none' || !this.db) {
            await this.initCriticalTables();
        }

        // close() 可能发生在等待旧初始化之后；每个异步阶段必须重新核对当前连接，
        // 不能用过期闭包在关闭后的连接上建表/写数据。
        if (!this.db) throw new Error('数据库连接不可用，无法初始化非关键表');
        const startTime = Date.now();
        const db = this.db;
        if (!db) throw new Error('数据库连接不可用，无法初始化非关键表');
        const epoch = this.connectionEpoch;

        try {
            console.log('🚀 [阶段2/3] 创建非关键表...');

            // 创建剩余的表
            await createSysDictTable(db);
            await createLlmPlatforms(db);
            await createLlmModelsTable(db);
            await createTranslateHistory(db);
            await createTranslateTerms(db);
            await createAssistantTable(db);

            // 新增：文档资产库/任务/删除日志表（幂等初始化，主进程专属）
            await this.createDocumentAssetTables();

            // 变更表结构
            await this.alterTable();
            await this.alterTableData();

            if (this.db !== db || this.connectionEpoch !== epoch) throw new Error('数据库连接在初始化期间关闭，已停止使用旧连接');
            this.initializationStage = 'secondary';

            const elapsed = Date.now() - startTime;
            console.log(`✅ [阶段2/3] 非关键表创建完成 (${elapsed}ms)`);
        } catch (err) {
            console.error('❌ 非关键表创建失败:', err);
            throw err;
        }
    }

    /**
     * ✨ 延迟初始化数据（启动阶段3）
     * 在窗口显示后执行
     * 预计耗时：200-800ms
     */
    public async initDataOnly(): Promise<void> {
        // 确保表已创建
        if (this.initializationStage === 'none' || this.initializationStage === 'critical') {
            await this.initSecondaryTables();
        }

        const startTime = Date.now();
        const db = this.db;
        if (!db) throw new Error('数据库连接不可用，无法初始化数据');

        try {
            console.log('🚀 [阶段3/3] 初始化数据...');

            // 初始化配置数据
            await initSysDictTable(db);
            await initLlmPlatforms(db);
            await initLlmModels(db);
            await AssistantInitData(db);

            this.initializationStage = 'full';

            const elapsed = Date.now() - startTime;
            console.log(`✅ [阶段3/3] 数据初始化完成 (${elapsed}ms)`);
            console.log(`🎉 数据库完全初始化完成`);
        } catch (err) {
            console.error('❌ 数据初始化失败:', err);
            throw err;
        }
    }

    /**
     * ✨ 获取数据库连接
     */
    public getDatabase(): Database | null {
        return this.db;
    }

    /**
     * ✨ 检查初始化状态
     */
    public getInitializationStage(): string {
        return this.initializationStage;
    }

    // ========== 保留原有方法以兼容现有代码 ==========

    public async initTables(): Promise<void> {
        this.dbPath = BuildPath.getDbPath();
        try {
            this.db = await open({
                filename: this.dbPath,
                driver: sqlite3.Database
            });
            console.log(`数据库初始化准备: ${this.dbPath}`);
            await this.createTable()

            //变更表结构
            await this.alterTable()
            //变更表数据
            await this.alterTableData()
            // 新增初始化数据
            await this.initData();
            this.initializationStage = 'full';
        } catch (err) {
            throw new Error(`数据库初始化失败: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    private async createTable(): Promise<void> {
        const db = this.db;
        if (!db) return;
        await createChatMessageHistoryTable(db)
        await createChatHistoryTable(db)
        await createFileStoreTable(db)
        await createSysDictTable(db)
        await createLlmPlatforms(db)
        await createLlmModelsTable(db)
        await createTranslateHistory(db)
        await createTranslateTerms(db)
        await createAssistantTable(db)
        await this.createDocumentAssetTables()

    }

    /**
     * 幂等创建文档资产相关表。用独立临时连接校验既有表结构需要额外开销，
     * 这里与其它表一致使用 CREATE TABLE IF NOT EXISTS，由 DocumentAssetService
     * 持有唯一 schema 定义。
     */
    private async createDocumentAssetTables(): Promise<void> {
        const db = this.db;
        if (!db) return;
        const probe = new DocumentAssetService({
            db,
            originalsDir: '',
            stagingDir: '',
            taskWorkDir: '',
            uploadDir: '',
            translateDir: '',
            ocrResultMdDir: '',
            ocrResultDocxDir: '',
            ocrImageDir: '',
            readResultDir: '',
        });
        await probe.initializeTables();
    }
    private async alterTable(): Promise<void> {
        const db = this.db;
        if (!db) return;
        await alterLlmModels(db)
    }
     private async alterTableData(): Promise<void> {
        const db = this.db;
        if (!db) return;
        await alterLlmModelsData(db)

    }
    private async initData(): Promise<void> {
        const db = this.db;
        if (!db) return;

        try {
            await initSysDictTable(db)
            await initLlmPlatforms(db)
            await initLlmModels(db)
            await AssistantInitData(db)
            console.log('数据库初始化数据完成');
        } catch (err) {
            console.error('数据库初始化数据失败:', err);
            throw err;
        }
    }



    public async close(): Promise<void> {
        // Invalidate old connections before waiting. Never reset the stage after a newer init has started.
        this.connectionEpoch += 1
        this.initializationStage = 'none'
        const current = this.db
        this.db = null
        if (!current) return
        await current.close().catch((error) => {
            console.warn('关闭数据库连接时出现异常:', error instanceof Error ? error.message : String(error))
        })
    }
}

export const sqliteDBInit = SqliteDBInit.getInstance();
