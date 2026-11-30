export type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';
export function authErrors(mode:AuthMode, email:string, password:string, confirmation:string, name:string, consent:boolean):Record<string,string> {
  const errors:Record<string,string>={};
  if(mode!=='reset' && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.trim().length>254 || /[^\x20-\x7e]/.test(email))) errors.email='Enter a valid email address.';
  if(mode==='login' && (!password || password.length>1024)) errors.password='Enter your password.';
  if((mode==='signup'||mode==='reset') && (password.length<12||password.length>128)) errors.password='Use 12–128 characters for your password.';
  if((mode==='signup'||mode==='reset') && password!==confirmation) errors.confirmation='Passwords do not match.';
  if(mode==='signup') {
    if(!name.trim()||name.trim().length>200||/[\u0000-\u001f\u007f]/.test(name)) errors.name='Enter a name of 1–200 characters.';
    if(!consent) errors.consent='Accept the Terms of Service and Privacy Policy to continue.';
  }
  return errors;
}
