export const DEVICE_CATEGORIES = ['相机', '投影仪', '电脑', '音频', '其他'] as const;
export type DeviceCategory = typeof DEVICE_CATEGORIES[number];
export const DEVICE_CODE_PATTERN = /^[A-Za-z0-9-]{1,32}$/;

export type DeviceInput = {
  code: string;
  name: string;
  category: DeviceCategory;
  location: string;
  note: string;
};

export type DeviceValidation = { value?: DeviceInput; message?: string };

export function validateDeviceInput(body: unknown, requireCode: boolean): DeviceValidation {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { message: '设备资料格式不正确' };
  }

  const input = body as Record<string, unknown>;
  const code = typeof input.code === 'string' ? input.code.trim() : '';
  if (requireCode && !DEVICE_CODE_PATTERN.test(code)) {
    return { message: '设备编号格式不正确' };
  }
  if (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.trim().length > 60) {
    return { message: '设备名称须为 1 至 60 字' };
  }
  if (typeof input.category !== 'string' || !DEVICE_CATEGORIES.includes(input.category as DeviceCategory)) {
    return { message: '设备分类不正确' };
  }
  if (input.location !== undefined && (typeof input.location !== 'string' || input.location.trim().length > 60)) {
    return { message: '存放位置不得超过 60 字' };
  }
  if (input.note !== undefined && (typeof input.note !== 'string' || input.note.trim().length > 500)) {
    return { message: '备注不得超过 500 字' };
  }

  return {
    value: {
      code: requireCode ? code.toUpperCase() : '',
      name: input.name.trim(),
      category: input.category as DeviceCategory,
      location: typeof input.location === 'string' ? input.location.trim() : '',
      note: typeof input.note === 'string' ? input.note.trim() : ''
    }
  };
}
