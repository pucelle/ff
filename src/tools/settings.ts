import {Connectable, getIncrementalId, Observed, UnObserved} from 'lupos'
import {EmptyBundler} from './bundler'
import {webStorage} from './storage'


/** 
 * Manage settings data.
 * Otherwise you should specify a default options for it.
 */
export abstract class Settings<O extends object> implements Observed, Connectable {

	readonly iid = getIncrementalId()
	readonly defaultData: UnObserved<O>

	/** Control saving delay. */
	readonly saveBundler: EmptyBundler

	/** 
	 * Current data, normally readonly outside,
	 * except you are really need to overwrite it.
	 */
	data: Partial<O>

	constructor(data: Partial<O>, defaultData: O) {
		this.data = data
		this.defaultData = defaultData

		this.saveBundler = new EmptyBundler(this.saveStorageData.bind(this))
	}

	onCreated() {}
	onConnected() {}
	onWillDisconnect() {}

	/** Get full data fulfilled by default data. */
	getFullData(): O {
		return {...this.defaultData, ...this.data}
	}

	/** Whether the settings contain an explicit value for this key. */
	has<K extends keyof O>(key: K): boolean {
		return Object.hasOwn(this.data, key)
	}

	/** Read the stored value, falling back to the default only for a missing key. */
	get<K extends keyof O>(key: K): Observed<O[K]> {
		return this.has(key) ? this.data[key] as Observed<O[K]> : this.defaultData[key]
	}

	/** Modify option key and value pair. */
	set<K extends keyof O>(key: K, value: O[K]) {
		if (!this.has(key) || this.data[key] !== value || typeof value === 'object') {
			this.data[key] = value
			this.saveBundler.call()
		}
	}

	/** Set new data. */
	setData(data: Partial<O>) {
		this.data = data
		this.saveBundler.call()
	}

	/** Modify option key and value pair. */
	delete<K extends keyof O>(key: K) {
		if (this.has(key)) {
			delete this.data[key]
			this.saveBundler.call()
		}
	}

	/** Save data to storage place. */
	protected abstract saveStorageData(): Promise<void> | void
}


/** Uses web storage to store settings data, can restore them after page reloaded. */
export class StorableSettings<O extends object> extends Settings<O> {

	protected readonly storageKey: string

	constructor(storageKey: string, defaultData: O) {
		if (!storageKey) {
			throw new Error(`You must provide "storageKey" when using "StorableSettings"!`)
		}
		
		super(webStorage.get(storageKey, {}), defaultData)
		this.storageKey = storageKey
	}

	/** Save data to storage. */
	protected saveStorageData() {
		webStorage.set(this.storageKey, this.data)
	}
}
