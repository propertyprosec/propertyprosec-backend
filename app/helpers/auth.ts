import axios from 'axios'

export const getGoogleUserProfile = async (accessToken: string) => {
  try {
    const response = await axios.get('https://www.googleapis.com/userinfo/v2/me', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })

    return response.data
  } catch (error: any) {
    throw error.response || error
  }
}

export const verifyGoogleIdToken = async (idToken: string) => {
  try {
    const response = await axios.get('https://oauth2.googleapis.com/tokeninfo', {
      params: { id_token: idToken },
    })

    return response.data
  } catch (error: any) {
    throw new Error('Invalid Google ID token')
  }
}
