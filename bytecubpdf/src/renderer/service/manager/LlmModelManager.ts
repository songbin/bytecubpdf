
import { SettingLLMModel, SettingLLMPlatform } from '@/renderer/model/settings/SettingLLM';
import SqliteDbCore from '@/renderer/service/core/SqliteDbCore';

export class LlmModelManager {
    private readonly platformTable = 'llm_platforms';
    private readonly modelTable = 'llm_models';
    
    // 添加或更新平台
    public async savePlatform(platform: Omit<SettingLLMPlatform, 'models'>): Promise<void> {
        const platformId = platform.id || crypto.randomUUID().replace(/-/g, '');
        
        // 先检查平台是否已存在
        const existingPlatform = await this.getPlatformBasicInfo(platformId);
        
        if (existingPlatform) {
            // 更新现有平台(保留createAt)
            await SqliteDbCore.executeQuery(`
                UPDATE ${this.platformTable} SET
                    platformName = ?,
                    protocolType = ?,
                    apiKey = ?,
                    apiUrl = ?,
                    isActive = ?
                WHERE id = ?
            `, [
                platform.platformName,
                platform.protocolType,
                platform.apiKey,
                platform.apiUrl,
                platform.isActive ?? true,
                platformId
            ]);
        } else {
            // 插入新平台
            await SqliteDbCore.executeQuery(`
                INSERT INTO ${this.platformTable} 
                (id, platformName, protocolType, apiKey, apiUrl, isActive)
                VALUES (?, ?, ?, ?, ?, ?)
            `, [
                platformId, 
                platform.platformName, 
                platform.protocolType, 
                platform.apiKey, 
                platform.apiUrl,
                platform.isActive ?? true
            ]);
        }
    }

    // 获取平台下的所有模型
    public async getModelsByPlatform(platformId: string): Promise<SettingLLMModel[]> {
        const models = await SqliteDbCore.executeQuery(
            `SELECT * FROM ${this.modelTable} WHERE platformId = ?`,
            [platformId]
        ) as unknown[] || [];
        
        return models.map(model => ({
            ...(model as Omit<SettingLLMModel, 'types'> & { types: string }),
            types: JSON.parse((model as any).types) as Array<'text' | 'vision' | 'embedded' | 'multi'>
        }));
    }

    // 获取平台下可用于图像识别的模型（视觉模型或多模态模型）
    public async getVisionAndMultiModelsByPlatform(platformId: string): Promise<SettingLLMModel[]> {
        const models = await SqliteDbCore.executeQuery(
            `SELECT * FROM ${this.modelTable} WHERE platformId = ? AND (types LIKE '%"vision"%' OR types LIKE '%"multi"%')`,
            [platformId]
        ) as unknown[] || [];
        
        return models.map(model => ({
            ...(model as Omit<SettingLLMModel, 'types'> & { types: string }),
            types: JSON.parse((model as any).types) as Array<'text' | 'vision' | 'embedded' | 'multi'>
        }));
    }

    // 获取所有平台
    public async getPlatforms(): Promise<SettingLLMPlatform[]> {
        const platforms = await SqliteDbCore.executeQuery(
            `SELECT * FROM ${this.platformTable} ORDER BY createdAt desc`
        ) as unknown[] || [];
        
        const result = await Promise.all(platforms.map(async (platform) => {
            const models = await this.getModelsByPlatform((platform as any).id);
            return { ...(platform as Omit<SettingLLMPlatform, 'models'>), models };
        }));

        // 将硅基免费平台排在第一位
        const siliconFlowFreeIndex = result.findIndex(p => p.id === 'siliconflowfree_builtin');
        if (siliconFlowFreeIndex > 0) {
            const [siliconFlowFree] = result.splice(siliconFlowFreeIndex, 1);
            result.unshift(siliconFlowFree);
        }

        return result;
    }

    // 获取单个平台
    public async getPlatform(id: string): Promise<SettingLLMPlatform | null> {
        const [platform] = await SqliteDbCore.executeQuery(
            `SELECT * FROM ${this.platformTable} WHERE id = ?`,
            [id]
        ) as unknown[] || [];
        
        if (!platform) return null;
        
        const models = await this.getModelsByPlatform(id);
        return { ...(platform as Omit<SettingLLMPlatform, 'models'>), models };
    }

      // 获取单个平台基本信息（不包含模型）
      public async getPlatformBasicInfo(id: string): Promise<Omit<SettingLLMPlatform, 'models'> | null> {
        const [platform] = await SqliteDbCore.executeQuery(
            `SELECT * FROM ${this.platformTable} WHERE id = ?`,
            [id]
        ) as unknown[] || [];
        
        return platform ? (platform as Omit<SettingLLMPlatform, 'models'>) : null;
    } 

    // 添加或更新模型
    public async saveModel(platformId: string, model: SettingLLMModel): Promise<void> {
        await SqliteDbCore.insertData(this.modelTable, {
            id: model.id,
            platformId,
            name: model.name,
            types: JSON.stringify(model.types),
            pricingType: model.pricingType,
        });
    }
    
    // 添加模型
    public async addModel(model: SettingLLMModel): Promise<void> {
        await this.saveModel(model.platformId, model);
    }
    
    // 更新模型
    public async updateModel(model: SettingLLMModel): Promise<void> {
        console.log('updateModel', model);
        await SqliteDbCore.executeQuery(
            `UPDATE ${this.modelTable} SET 
                id = ?,
                name = ?, 
                types = ?,
                pricingType = ?
            WHERE auto_id = ?`,
            [model.id, model.name, JSON.stringify(model.types), model.pricingType, model.auto_id]
        );
    }

    // 获取单个模型
    public async getModel(platformId: string, modelId: string): Promise<SettingLLMModel | null> {

        const [model] = await SqliteDbCore.executeQuery<{
            id: string;
            platformId: string;
            name: string;
            types: string;
        }>(
            `SELECT * FROM ${this.modelTable} WHERE platformId = ? AND id = ?`, 
            [platformId, modelId]
        ) || [];
        
        if (!model) return null;
        
        return {
            ...model,
            types: JSON.parse(model.types)
        };
    }

    // 删除平台及其关联模型
    public async deletePlatform(id: string): Promise<void> {
        await SqliteDbCore.beginTransaction();
        try {
            // 修改为符合SqliteDbCore的调用方式
            await SqliteDbCore.deleteData(this.modelTable, 'platformId = ?', [id]);
            await SqliteDbCore.deleteData(this.platformTable, 'id = ?', [id]);
            await SqliteDbCore.commit();
        } catch (error) {
            await SqliteDbCore.rollback();
            throw error;
        }
    }

    // 删除模型
    public async deleteModel(platformId: string, modelId: string): Promise<void> {
        if (!platformId?.trim() || !modelId?.trim()) return;

        try {
            // 静默处理不存在的情况
            const existing = await this.getModel(platformId, modelId);
            if (!existing) return;
            
            // 执行静默删除（不检查删除结果）
            await SqliteDbCore.deleteData(this.modelTable, 'platformId = ? AND id = ?', [platformId, modelId]);
        } catch (error) {
            // 静默处理所有错误
            console.error('删除模型时发生静默错误:', error);
        }
    }

    // 关闭数据库连接
    public async close(): Promise<void> {
        await SqliteDbCore.close();
    }

    // 新增方法：使用事务同时保存平台和模型
    public async savePlatformWithModels(platform: SettingLLMPlatform): Promise<void> {
        await SqliteDbCore.beginTransaction();
        try {
            // 保存平台信息
            await this.savePlatform(platform);
            
            // 先删除该平台下所有旧模型
            await SqliteDbCore.deleteData(this.modelTable, 'platformId = ?', [platform.id]);
            
            // 保存所有新模型
            for (const model of platform.models) {
                await this.saveModel(platform.id, model);
            }
            
            await SqliteDbCore.commit();
        } catch (error) {
            await SqliteDbCore.rollback();
            throw error;
        }
    }
}