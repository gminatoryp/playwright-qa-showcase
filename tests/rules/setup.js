// Quiet the Firestore SDK for the rules suite.
//
// Roughly half of these tests assert that an operation is *denied*, and the SDK
// logs every PERMISSION_DENIED it receives at error level — one multi-line
// GrpcConnection block per denial. On a green run that is ~250 blocks of
// expected output around a single "570 passed" line, which trains you to skim
// past exactly the region where a real failure would appear.
//
// This silences the SDK's logger only. Rejected promises still reject, so
// assertFails sees precisely what it saw before; a genuine failure still prints
// its assertion and its stack.
import { setLogLevel } from 'firebase/firestore';

setLogLevel('silent');
