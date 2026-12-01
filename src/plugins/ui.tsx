/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ModalContent, ModalHeader, ModalRoot } from "@utils/modal";
import type { ComponentType, PropsWithChildren } from "react";

// @utils/modal types these as `never` for the lazy proxy, which JSX cannot call.
type ModalPiece = ComponentType<PropsWithChildren<Record<string, any>>>;

export const Modal = ModalRoot as unknown as ModalPiece;
export const ModalTitle = ModalHeader as unknown as ModalPiece;
export const ModalBody = ModalContent as unknown as ModalPiece;
