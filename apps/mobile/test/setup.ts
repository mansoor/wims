jest.mock('../src/platform/db', () => jest.requireActual<typeof import('./fakes/platform')>('./fakes/platform').db);
jest.mock('../src/platform/secret', () => jest.requireActual<typeof import('./fakes/platform')>('./fakes/platform').secret);
jest.mock('../src/platform/photos', () => jest.requireActual<typeof import('./fakes/platform')>('./fakes/platform').photos);
jest.mock('../src/platform/notify', () => jest.requireActual<typeof import('./fakes/platform')>('./fakes/platform').notify);
jest.mock('../src/platform/video', () => jest.requireActual<typeof import('./fakes/platform')>('./fakes/platform').video);
jest.mock('../src/platform/contacts', () => jest.requireActual<typeof import('./fakes/platform')>('./fakes/platform').contacts);
jest.mock('@expo-google-fonts/hanken-grotesk', () => ({ useFonts: () => [true, null] }));
jest.mock('@expo-google-fonts/jetbrains-mono', () => ({}));
jest.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove: () => undefined }) }));
