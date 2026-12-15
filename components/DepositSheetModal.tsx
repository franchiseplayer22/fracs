import React from 'react'
import {
  Modal, View, Text, Pressable, StyleSheet,
  Alert, Share, Linking,
} from 'react-native'
import QRCode from 'react-native-qrcode-svg'
import { IS_MAINNET, formatSol } from '../lib/solana'

interface Props {
  visible: boolean
  onClose: () => void
  walletAddress: string | null
  balanceLamports?: bigint
  sgtVerified?: boolean
  sgtMemberNumber?: number | null
  verifyingSgt?: boolean
  onVerifySgt?: () => void
  onConnectWallet?: () => void
  onDisconnectWallet?: () => void
}

export default function DepositSheetModal({
  visible,
  onClose,
  walletAddress,
  balanceLamports,
  sgtVerified,
  sgtMemberNumber,
  verifyingSgt,
  onVerifySgt,
  onConnectWallet,
  onDisconnectWallet,
}: Props) {
  const addr = walletAddress ?? ''
  const display = addr ? `${addr.slice(0, 6)}...${addr.slice(-6)}` : 'No wallet connected'

  async function shareAddress() {
    if (!addr) return
    try {
      await Share.share({ message: addr })
    } catch {
      Alert.alert('Wallet Address', addr)
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={s.backdrop} onPress={onClose} />

      <View style={s.sheet}>
        <View style={s.handle} />

        <Text style={s.title}>Solana Wallet ({IS_MAINNET ? 'Mainnet' : 'Devnet'})</Text>
        <Text style={s.sub}>
          {addr
            ? `Balance: ${balanceLamports !== undefined ? formatSol(balanceLamports) : 'Loading…'}`
            : 'Connect a Solana Mobile wallet to wager SOL'}
        </Text>

        <View style={s.qrWrap}>
          {addr ? (
            <QRCode
              value={addr}
              size={188}
              backgroundColor="#fff"
              color="#000"
            />
          ) : (
            <View style={s.qrPlaceholder}>
              <Text style={s.qrPlaceholderTxt}>Connect MWA / Seed Vault</Text>
            </View>
          )}
        </View>

        {addr ? (
          <>
            <Pressable style={s.addrRow} onPress={shareAddress}>
              <Text style={s.addrTxt} numberOfLines={1}>{display}</Text>
              <View style={s.copyBtn}>
                <Text style={s.copyBtnTxt}>Share</Text>
              </View>
            </Pressable>

            {onVerifySgt && (
              <Pressable
                style={[s.sgtBtn, sgtVerified && s.sgtBtnVerified]}
                onPress={onVerifySgt}
                disabled={verifyingSgt || sgtVerified}
              >
                <Text style={[s.sgtBtnTxt, sgtVerified && { color: '#C9A227' }]}>
                  {sgtVerified
                    ? sgtMemberNumber
                      ? `Seeker #${sgtMemberNumber} Verified ✓`
                      : 'Seeker Genesis Token Verified ✓'
                    : verifyingSgt
                      ? 'Verifying Seeker Genesis Token…'
                      : 'Verify Seeker Genesis Token (SGT)'}
                </Text>
              </Pressable>
            )}

            {!IS_MAINNET && (
              <Pressable
                style={s.faucetBtn}
                onPress={() => Linking.openURL('https://faucet.solana.com/')}
              >
                <Text style={s.faucetTxt}>Need Devnet SOL? Open Solana Faucet ↗</Text>
              </Pressable>
            )}

            {onDisconnectWallet && (
              <Pressable
                style={s.disconnectBtn}
                onPress={() => {
                  onClose()
                  onDisconnectWallet()
                }}
              >
                <Text style={s.disconnectTxt}>Disconnect Wallet</Text>
              </Pressable>
            )}
          </>
        ) : (
          onConnectWallet && (
            <Pressable
              style={s.connectBtn}
              onPress={() => {
                onClose()
                onConnectWallet()
              }}
            >
              <Text style={s.connectBtnTxt}>Connect Wallet</Text>
            </Pressable>
          )
        )}

        <Text style={s.note}>
          Solana {IS_MAINNET ? 'Mainnet-Beta' : 'Devnet'} · Real on-chain SOL stakes via MWA
        </Text>

        <Pressable style={s.closeBtn} onPress={onClose}>
          <Text style={s.closeBtnTxt}>Close</Text>
        </Pressable>
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    backgroundColor: '#111',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingBottom: 40,
    paddingTop: 14,
    alignItems: 'center',
    gap: 0,
    borderTopWidth: 1,
    borderTopColor: '#222',
  },
  handle: {
    width: 36, height: 4, borderRadius: 2,
    backgroundColor: '#333', marginBottom: 18,
  },
  title: {
    fontSize: 20, fontWeight: '700', color: '#fff',
    marginBottom: 6,
  },
  sub: {
    fontSize: 13, color: '#8a8a8a', marginBottom: 22,
  },
  qrWrap: {
    padding: 16, backgroundColor: '#fff', borderRadius: 16,
    marginBottom: 20,
  },
  qrPlaceholder: {
    width: 188, height: 188, alignItems: 'center', justifyContent: 'center',
  },
  qrPlaceholderTxt: { color: '#666', fontSize: 13, fontWeight: '600' },
  addrRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#1a1a1a', borderRadius: 12,
    borderWidth: 1, borderColor: '#2a2a2a',
    paddingVertical: 10, paddingLeft: 14, paddingRight: 8,
    gap: 10, alignSelf: 'stretch', marginBottom: 12,
  },
  addrTxt: { flex: 1, fontSize: 13, color: '#bbb', fontFamily: 'monospace' },
  copyBtn: {
    backgroundColor: '#2a2a2a', borderRadius: 8,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  copyBtnTxt: { fontSize: 12, fontWeight: '600', color: '#fff' },
  faucetBtn: { marginBottom: 12, paddingVertical: 6 },
  faucetTxt: { fontSize: 13, color: '#9945FF', fontWeight: '600' },
  sgtBtn: {
    width: '100%',
    height: 44,
    borderRadius: 22,
    backgroundColor: '#1a1a1a',
    borderWidth: 1,
    borderColor: '#C9A22755',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  sgtBtnVerified: {
    backgroundColor: '#C9A22718',
    borderColor: '#C9A227',
  },
  sgtBtnTxt: { fontSize: 13, color: '#fff', fontWeight: '600' },
  disconnectBtn: { marginBottom: 12, paddingVertical: 6 },
  disconnectTxt: { fontSize: 13, color: '#ff453a', fontWeight: '600' },
  connectBtn: {
    width: '100%', height: 48, borderRadius: 24,
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
    marginBottom: 14,
  },
  connectBtnTxt: { fontSize: 15, fontWeight: '700', color: '#000' },
  note: { fontSize: 11, color: '#5c5c5c', marginBottom: 18, textAlign: 'center' },
  closeBtn: {
    width: '100%', height: 48, borderRadius: 24,
    backgroundColor: '#1c1c1e',
    alignItems: 'center', justifyContent: 'center',
  },
  closeBtnTxt: { fontSize: 16, fontWeight: '600', color: '#fff' },
})
