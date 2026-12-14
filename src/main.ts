import { MaybeAudioElement, AudioElement, AudioState } from "./audio";
import { FileHandler } from "./filehandler";
import { App, Plugin, PluginManifest } from "obsidian";
import { SoundifySettings, SoundifySettingsTab, SoundSetting } from "./settings";

export default class Soundify extends Plugin {
	public file: FileHandler;
	public settings: SoundifySettings;
	private sounds: Record<string, MaybeAudioElement>;
	private observer: MutationObserver | null = null;

	constructor(app: App, manifest: PluginManifest) {
		super(app, manifest);
		this.sounds = {};
		this.settings = new SoundifySettings();
		this.file = new FileHandler(this.app.vault.adapter, manifest.id);
	}

	destructor() {
		if (this.observer) this.observer.disconnect();
	}

	ensure_sound_loaded(sound: string): void {
		const updateAudio = (setting: SoundSetting) => {
			this.sounds[sound] =
				setting.getPath() != ""
					? new AudioElement(
							this.file.getLocalResource(setting.getPath()),
							setting.data.volume,
						)
					: null;
		};

		const setting = this.settings.sounds[sound];
		updateAudio(setting);
		setting.addListener(updateAudio);
	}

	async ensure_folder_exists(path: string): Promise<void> {
		if (!(await this.file.exists(path))) await this.file.folderCreate(path);
	}

	async unarchive_media(path: string) {
		await this.file.unzipLocalToLocal(path);
	}

	async onload() {
		const mediaPath = this.file.getLocalPath("media");

		if (await this.file.exists(this.file.getLocalPath("media.zip"))) {
			const zipPath = this.file.getLocalPath("media.zip");

			const hashPath: string = mediaPath + "/.hash";
			const readHash: string | null = await this.file.readString(hashPath);
			const zipHash: string = await this.file.fileFingerprint(zipPath);
			if (!(await this.file.exists(mediaPath)) || !readHash || readHash != zipHash) {
				await this.file.folderDelete(mediaPath);
				await this.file.folderCreate(mediaPath);
				await this.unarchive_media("media.zip");
				await this.file.writeString(hashPath, zipHash);
			}
		} else await this.ensure_folder_exists(mediaPath);

		await this.ensure_folder_exists(`${mediaPath}/checkbox_on`);
		await this.ensure_folder_exists(`${mediaPath}/checkbox_off`);
		await this.ensure_folder_exists(`${mediaPath}/bases_click`);
		await this.ensure_folder_exists(`${mediaPath}/bases_hover`);
		await this.ensure_folder_exists(`${mediaPath}/file_open`);
		await this.ensure_folder_exists(`${mediaPath}/startup`);
		await this.ensure_folder_exists(`${mediaPath}/key_down`);
		await this.ensure_folder_exists(`${mediaPath}/key_up`);

		await this.settings.load(this);
		this.addSettingTab(new SoundifySettingsTab(this.app, this));

		// TODO: replace with scan of media/
		this.ensure_sound_loaded("checkbox_on");
		this.ensure_sound_loaded("checkbox_off");
		this.ensure_sound_loaded("bases_click");
		this.ensure_sound_loaded("bases_hover");
		this.ensure_sound_loaded("file_open");
		this.ensure_sound_loaded("startup");
		this.ensure_sound_loaded("key_down");
		this.ensure_sound_loaded("key_up");

		this.enableObserver();

		this.registerEvent(
			this.app.workspace.on("file-open", () => {
				if (!this.sounds["file_open"]) return;

				// This ensures the sound doesn't play when the app starts with a loaded file and lets the startup sound take precedence.
				if (this.sounds["startup"] && this.sounds["startup"].state == AudioState.PLAYING)
					return;

				if (
					this.sounds["bases_click"] &&
					this.sounds["bases_click"].state == AudioState.PLAYING
				)
					return;

				this.sounds["file_open"].setPosition(0);
				this.sounds["file_open"].setVolume(this.settings.sounds["file_open"].data.volume);
				this.sounds["file_open"].play();
			}),
		);

		if (this.sounds["startup"]) {
			this.sounds["startup"].setPosition(0);
			this.sounds["startup"].setVolume(this.settings.sounds["startup"].data.volume);
			this.sounds["startup"].play();
		}

		document.addEventListener("keydown", (e) => {
			if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
			if (!this.sounds["key_down"]) return;
			this.sounds["key_down"].setPosition(0);
			this.sounds["key_down"].setVolume(this.settings.sounds["key_down"].data.volume);
			this.sounds["key_down"].play();
		});

		document.addEventListener("keyup", (e) => {
			if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
			if (!this.sounds["key_up"]) return;
			this.sounds["key_up"].setPosition(0);
			this.sounds["key_up"].setVolume(this.settings.sounds["key_up"].data.volume);
			this.sounds["key_up"].play();
		});
	}

	onunload() {
		if (this.observer) this.observer.disconnect();
	}

	private enableObserver() {
		this.observer = new MutationObserver(() => {
			this.attachBasesHoverListeners();
			this.attachCheckboxListeners();
		});
		this.observer.observe(document.body, {
			childList: true,
			subtree: true,
		});
		this.attachBasesHoverListeners();
		this.attachCheckboxListeners();
	}

	private attachBasesHoverListeners() {
		document.querySelectorAll(".bases-cards-item").forEach((card) => {
			const el = card as HTMLElement & {
				_hoverSoundHandler?: EventListener;
				_clickSoundHandler?: EventListener;
			};
			if (el._hoverSoundHandler) el.removeEventListener("mouseenter", el._hoverSoundHandler);
			el._hoverSoundHandler = () => {
				if (!this.sounds["bases_hover"]) return;
				this.sounds["bases_hover"].setPosition(0);
				this.sounds["bases_hover"].setVolume(
					this.settings.sounds["bases_hover"].data.volume,
				);
				this.sounds["bases_hover"].play();
			};
			el.addEventListener("mouseenter", el._hoverSoundHandler);

			if (el._clickSoundHandler) el.removeEventListener("mouseup", el._clickSoundHandler);
			el._clickSoundHandler = () => {
				if (!this.sounds["bases_click"]) return;
				this.sounds["bases_click"].setPosition(0);
				this.sounds["bases_click"].setVolume(
					this.settings.sounds["bases_click"].data.volume,
				);
				this.sounds["bases_click"].play();
			};
			el.addEventListener("mouseup", el._clickSoundHandler);
		});
	}

	private attachCheckboxListeners() {
		const attachCheckboxSound = (checkboxes: NodeListOf<HTMLInputElement>) => {
			checkboxes.forEach((checkbox) => {
				const el = checkbox as HTMLInputElement & { _soundHandler?: EventListener };

				if (el._soundHandler) el.removeEventListener("click", el._soundHandler);

				el._soundHandler = () => {
					const soundKey = el.checked ? "checkbox_on" : "checkbox_off";
					const sound = this.sounds[soundKey];

					if (sound) {
						sound.setPosition(0);
						sound.setVolume(this.settings.sounds[soundKey].data.volume);
						sound.play();
					}
				};

				el.addEventListener("click", el._soundHandler);
			});
		};

		attachCheckboxSound(document.querySelectorAll(".metadata-input-checkbox"));
		attachCheckboxSound(document.querySelectorAll(".task-list-item-checkbox"));
	}
}
