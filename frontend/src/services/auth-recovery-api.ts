import {backendGet,backendPost} from './backend-client';
export const recoveryOptions=()=>backendGet<{passwordRecoveryAvailable:boolean}>('/api/v1/auth/recovery-options');
export const requestRecovery=(email:string)=>backendPost<{message:string}>('/api/v1/auth/forgot-password',{email:email.trim()});
export const resetPassword=(token:string,password:string)=>backendPost<{message:string}>('/api/v1/auth/reset-password',{token,password});
