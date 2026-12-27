/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

// Ported from Vencord's VolumeBooster plugin (Nuckyz, sadan).
interface StreamData {
    audioContext: AudioContext;
    gainNode?: GainNode;
    sinkId: string | "default";
    stream: MediaStream;
    streamSourceNode?: MediaStreamAudioSourceNode;
    _mute: boolean;
    _volume: number;
}

const plugin = {
    ...definePlugin({
        name: "VolumeBooster",
        title: "Volume amplifié",
        description: "Permet de monter le volume d'une personne ou d'un stream au-dessus du maximum de Discord.",
        category: "interface",
        enabledByDefault: true,
        restartNeeded: true,
        settings: {
            multiplier: {
                type: "number",
                label: "Multiplicateur du maximum",
                description: "2 = jusqu'à 400 %. Attention à tes oreilles.",
                default: 2,
                min: 1,
                max: 5
            }
        },

        patches: [
            {
                find: "#{intl::USER_VOLUME}",
                replacement: {
                    match: /(?<=maxValue:)\i\.isPlatformEmbedded\?200:100(?=,)/,
                    replace: "200*$self.getMultiplier()"
                }
            },
            {
                find: "currentVolume:",
                replacement: {
                    match: /(?<=maxValue:)\i\.\i\?(\d+?):\d+?(?=,)/,
                    replace: (_, higherMaxVolume) => `${higherMaxVolume}*$self.getMultiplier()`
                }
            },
            // The browser engine caps an <audio> element at 100 %, so go through a gain node instead.
            ...(IS_DISCORD_DESKTOP ? [] : [{
                find: "streamSourceNode",
                group: true,
                replacement: [
                    { match: /Math\.max.{0,30}\)\)/, replace: "arguments[0]" },
                    { match: /\}return"video"/, replace: "this.updateAudioElement();$&" },
                    { match: /\.volume=this\._volume\/100;/, replace: ".volume=0.00;$self.patchVolume(this);" }
                ]
            }]),
            // Never sync a volume above 200 to Discord's servers.
            {
                find: "AudioContextSettingsMigrated",
                replacement: [
                    {
                        match: /(?<=isLocalMute\(\i,\i\),volume:(\i).+?\(0,\i\.\i\)\(\i,\i,\{volume:)\1(?=\}\))/,
                        replace: "$&>200?200:$&"
                    },
                    {
                        match: /(?<=Object\.entries\(\i\.localMutes\).+?volume:).+?(?=,)/,
                        replace: "$&>200?200:$&"
                    },
                    {
                        match: /(?<=Object\.entries\(\i\.localVolumes\).+?volume:).+?(?=})/,
                        replace: "$&>200?200:$&"
                    }
                ]
            },
            // ...and do not let that sync lower the local value again.
            {
                find: '="MediaEngineStore",',
                replacement: {
                    match: /(\.settings\.audioContextSettings.+?)(\i\[\i\])=(\i\.volume)(.+?setLocalVolume\(\i,).+?\)/,
                    replace: (_, rest1, localVolume, syncVolume, rest2) => rest1
                        + `(${localVolume}>200?void 0:${localVolume}=${syncVolume})`
                        + rest2
                        + `${localVolume}??${syncVolume})`
                }
            }
        ]
    }),

    getMultiplier() {
        return Math.min(5, Math.max(1, Number(pluginSettings("VolumeBooster").multiplier) || 1));
    },

    patchVolume(data: StreamData) {
        if (data.stream.getAudioTracks().length === 0) return;

        data.streamSourceNode ??= data.audioContext.createMediaStreamSource(data.stream);

        if (!data.gainNode) {
            const gain = data.gainNode = data.audioContext.createGain();
            data.streamSourceNode.connect(gain);
            gain.connect(data.audioContext.destination);
        }

        const context = data.audioContext as any;
        if (data.sinkId != null && data.sinkId !== context.sinkId && "setSinkId" in AudioContext.prototype) {
            context.setSinkId(data.sinkId === "default" ? "" : data.sinkId);
        }

        data.gainNode.gain.value = data._mute ? 0 : data._volume / 100;
    }
};

export default plugin;
