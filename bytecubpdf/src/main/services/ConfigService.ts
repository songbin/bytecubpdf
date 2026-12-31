import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron'; 
// import  BuildPath  from '@/main/core/BuildPath';
import {STORAGE_CONFIG, DB_CONFIG} from '@/shared/constants/dfconstants'
import {
    applyDocumentServiceUpdate,
    getDocumentServicesSnapshot,
    type DocumentServicesSettings,
    type DocumentServiceErrorCode,
} from '@/shared/documentServices'
class ConfigService {
    private configPath: string;
    private config: any;

    constructor() {
        // 构建配置文件的路径
        const usePath =  path.join(app.getPath('userData'),  STORAGE_CONFIG.config);
        const parentDir = path.dirname(usePath); 
        if (!fs.existsSync(parentDir)) {
            fs.mkdirSync(parentDir, { recursive: true });
        }
        this.configPath = usePath;
        // 初始化配置
        this.loadConfig();
    }
    /**
     * 设置文件存储路径到配置中
     * @param path 文件存储路径
     */
    public saveFileStoragePath(path: string): void {
        this.loadConfig();
        const lastPath = this.get('fileStoragePath');
        if (lastPath) {
            this._setImMem('lastFileStoragePath', lastPath);
        }
        this._setImMem('fileStoragePath', path);
        this.saveConfig()
    }

    /**
     * 从配置中获取文件存储路径
     * @returns 文件存储路径，如果未设置则返回undefined
     */
    public getFileStoragePath(): string | undefined {
        this.loadConfig();
        return this.get('fileStoragePath');
    }

    /**
     * 从配置中获取上次文件存储路径
     * @returns 上次文件存储路径，如果未设置则返回undefined
     */
    public getLastFileStoragePath(): string {
        try {
            this.loadConfig();
            return this.get('lastFileStoragePath') || '';
        } catch (e) {
            return '';
        }
    }

    public getDocumentServicesSettings(): DocumentServicesSettings {
        this.loadConfig();
        return getDocumentServicesSnapshot(this.get('documentServices'));
    }

    /**
     * Main-process-only MinerU runtime credentials for the read parse client.
     * The plaintext token never leaves the main process (matches the snapshot
     * contract in shared/documentServices.ts: snapshot exposes hasApiKey only).
     */
    public getMineruRuntimeConfig(): { enabled: boolean; baseUrl: string; apiKey: string } {
        this.loadConfig();
        const raw = (this.config && typeof this.config === 'object' && !Array.isArray(this.config)
            ? this.config
            : {}) as Record<string, unknown>;
        const services = (raw.documentServices && typeof raw.documentServices === 'object' && !Array.isArray(raw.documentServices)
            ? raw.documentServices
            : {}) as Record<string, unknown>;
        const mineru = (services.mineru && typeof services.mineru === 'object' && !Array.isArray(services.mineru)
            ? services.mineru
            : {}) as Record<string, unknown>;
        return {
            enabled: mineru.enabled === undefined ? true : mineru.enabled === true,
            baseUrl: typeof mineru.baseUrl === 'string' && mineru.baseUrl.trim() ? mineru.baseUrl.trim() : 'https://mineru.net/api/v4',
            apiKey: typeof mineru.apiKey === 'string' ? mineru.apiKey.trim() : '',
        };
    }

    /**
     * Persists a validated document-service configuration. Only whitelisted
     * fields are written by applyDocumentServiceUpdate; the plaintext token is
     * kept in the main-process config and is never returned to the renderer.
     */
    public saveDocumentServiceSettings(serviceId: unknown, input: unknown): DocumentServicesSettings {
        this.loadConfig();
        const currentConfig = this.config && typeof this.config === 'object' && !Array.isArray(this.config)
            ? this.config
            : {};
        const result = applyDocumentServiceUpdate(
            currentConfig.documentServices,
            serviceId,
            input,
        );
        if (!result.ok) {
            const error = new Error(result.error) as Error & { code?: DocumentServiceErrorCode };
            error.code = result.error;
            throw error;
        }

        this.config = { ...currentConfig, documentServices: result.services };
        this.saveConfigStrict();
        return result.snapshot;
    }

    private loadConfig() {
        try {
            // 读取配置文件内容
            const data = fs.readFileSync(this.configPath, 'utf8');
            // 解析JSON数据
            this.config = JSON.parse(data);
        } catch (error) {
            // 如果文件不存在或解析出错，使用空对象
            this.config = {};
        }
    }

    private saveConfig() {
        try {
            // 将配置对象转换为JSON字符串
            const data = JSON.stringify(this.config, null, 2);
            // 将JSON字符串写入配置文件
            fs.writeFileSync(this.configPath, data, 'utf8');
        } catch (error) {
            console.error('Failed to save config:', error);
        }
    }

    private saveConfigStrict() {
        const data = JSON.stringify(this.config, null, 2);
        const tempPath = `${this.configPath}.tmp`;
        try {
            fs.writeFileSync(tempPath, data, 'utf8');
            fs.renameSync(tempPath, this.configPath);
        } catch (error) {
            try {
                if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
            } catch {
                // 保留原始保存错误
            }
            console.error('Failed to save config:', error);
            throw new Error('config_save_failed');
        }
    }

    private get(key: string): any {
        // 获取配置项的值
        return this.config[key];
    }
    
    private set(key: string, value: any): void {
        // 设置配置项的值
        this.config[key] = value;
        // 保存配置
        this.saveConfig();
    }
    /**不保存到为你教案*/
    private _setImMem(key: string, value: any): void {
        // 设置配置项的值
        this.config[key] = value;
    }
}

export default ConfigService;
