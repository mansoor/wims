import { Redirect } from 'expo-router';

/** Android also opens the app at the address that ends the family sign-in. The sign-in screen has already dealt with it. */ // ACC-11
export default function Family() {
  return <Redirect href="/" />;
}
