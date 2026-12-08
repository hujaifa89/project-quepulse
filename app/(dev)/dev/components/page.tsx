import React from 'react';
import { ComponentsGalleryScreen } from '../../../../features/dev/ComponentsGalleryScreen';

export default function DevComponentsPage() {
  if (import.meta.env.PROD) {
    return null;
  }
  return <ComponentsGalleryScreen />;
}
